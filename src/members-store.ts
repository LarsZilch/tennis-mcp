import fs from "node:fs/promises";
import path from "node:path";
import { parse as parseCsv } from "csv-parse/sync";
import { differenceInYears, isValid, parse, parseISO } from "date-fns";
import * as XLSX from "xlsx";
import type { DataStatus, DetectedColumns, Member, MemberStoreSnapshot } from "./types.js";

const FIELD_ALIASES: Record<keyof Omit<Member, "raw" | "age" | "fullName">, string[]> = {
  memberId: ["mitgliedsnummer", "mitglied nr", "mitglied-nr", "id nr", "id-nr", "idnr", "id", "vereinsnr"],
  firstName: ["vorname", "firstname", "first name", "given name"],
  lastName: ["nachname", "name", "lastname", "last name", "surname", "familienname"],
  gender: ["geschlecht", "gender", "sex", "geschlechtspielbetrieb"],
  birthDate: ["geburtsdatum", "geburtstag", "gebdatum", "birthdate", "date of birth", "birthday"],
  entryDate: ["eintrittsdatum", "eintritt", "joined", "join date", "entry date"],
  exitDate: ["austrittsdatum", "austritt", "left", "leave date", "exit date"],
  status: ["status", "mitgliedsstatus", "state"],
  email: ["e-mail", "email", "mail", "emailadresse", "e mail"],
  phone: ["telefon", "telprivat", "tel privat", "telmobil", "tel mobil", "phone", "mobile", "handy"],
  street: ["straße", "strasse", "street", "address", "adresse"],
  zip: ["plz", "postleitzahl", "zip", "zipcode", "postal code"],
  city: ["ort", "stadt", "city", "town"],
  team: ["mannschaft", "team"],
  license: ["spiellizenz", "lizenz", "pass-lizenz-nr", "pass lizenz nr", "license", "lk"],
  role: ["funktion", "rolle", "role"],
};

const DATE_FORMATS = [
  "yyyy-MM-dd",
  "dd.MM.yyyy",
  "d.M.yyyy",
  "dd/MM/yyyy",
  "d/M/yyyy",
  "MM/dd/yyyy",
  "M/d/yyyy",
  "yyyyMMdd",
];

function normalizeHeader(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[_./]+/g, " ")
    .replace(/[^\p{Letter}\p{Number}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function clean(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const normalized = String(value).trim();
  return normalized.length > 0 ? normalized : undefined;
}

export function parseDateValue(value?: string): Date | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  const iso = parseISO(trimmed);
  if (isValid(iso)) return iso;

  for (const format of DATE_FORMATS) {
    const parsed = parse(trimmed, format, new Date());
    if (isValid(parsed)) return parsed;
  }

  return undefined;
}

function toIsoDate(value?: string): string | undefined {
  const parsed = parseDateValue(value);
  return parsed ? parsed.toISOString().slice(0, 10) : clean(value);
}

function detectColumns(headers: string[]): DetectedColumns {
  const normalizedHeaders = headers.map((header) => ({ original: header, normalized: normalizeHeader(header) }));
  const detected: DetectedColumns = {};

  for (const [field, aliases] of Object.entries(FIELD_ALIASES) as Array<[keyof DetectedColumns, string[]]>) {
    const normalizedAliases = aliases.map(normalizeHeader);
    const exact = normalizedHeaders.find((header) => normalizedAliases.includes(header.normalized));
    const partial =
      exact ??
      normalizedHeaders.find((header) =>
        normalizedAliases.some(
          (alias) =>
            alias.length >= 4 && (header.normalized.includes(alias) || alias.includes(header.normalized)),
        ),
      );

    if (partial) {
      detected[field] = partial.original;
    }
  }

  return detected;
}

function getMappedValue(row: Record<string, unknown>, detected: DetectedColumns, key: keyof DetectedColumns) {
  const column = detected[key];
  return column ? clean(row[column]) : undefined;
}

function normalizeMember(row: Record<string, unknown>, detected: DetectedColumns, referenceDate: Date): Member {
  const raw = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, clean(value) ?? ""]));
  const firstName = getMappedValue(row, detected, "firstName");
  const lastName = getMappedValue(row, detected, "lastName");
  const fullName = [firstName, lastName].filter(Boolean).join(" ").trim() || clean(raw.Name) || "Unbekannt";
  const birthDate = toIsoDate(getMappedValue(row, detected, "birthDate"));
  const birth = parseDateValue(birthDate);

  return {
    memberId: getMappedValue(row, detected, "memberId"),
    firstName,
    lastName,
    fullName,
    gender: getMappedValue(row, detected, "gender"),
    birthDate,
    age: birth ? differenceInYears(referenceDate, birth) : undefined,
    entryDate: toIsoDate(getMappedValue(row, detected, "entryDate")),
    exitDate: toIsoDate(getMappedValue(row, detected, "exitDate")),
    status: getMappedValue(row, detected, "status"),
    email: getMappedValue(row, detected, "email"),
    phone: getMappedValue(row, detected, "phone"),
    street: getMappedValue(row, detected, "street"),
    zip: getMappedValue(row, detected, "zip"),
    city: getMappedValue(row, detected, "city"),
    team: getMappedValue(row, detected, "team"),
    license: getMappedValue(row, detected, "license"),
    role: getMappedValue(row, detected, "role"),
    raw,
  };
}

function parseCsvRows(buffer: Buffer): Record<string, unknown>[] {
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes(";") ? ";" : ",";

  return parseCsv(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    delimiter,
  }) as Record<string, unknown>[];
}

function parseExcelRows(buffer: Buffer, filePath: string): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error(`Excel-Datei enthält keine Tabellenblätter: ${filePath}`);
  }

  const worksheet = workbook.Sheets[sheetName];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: "" });
}

export class MembersStore {
  private snapshot: MemberStoreSnapshot = {
    filePath: "",
    members: [],
    detectedColumns: {},
  };

  constructor(private readonly filePath: string) {}

  async load(): Promise<MemberStoreSnapshot> {
    const extension = path.extname(this.filePath).toLowerCase();
    const stat = await fs.stat(this.filePath);
    const buffer = await fs.readFile(this.filePath);
    const rows =
      extension === ".xlsx" || extension === ".xls" ? parseExcelRows(buffer, this.filePath) : parseCsvRows(buffer);
    const headers = rows[0] ? Object.keys(rows[0]) : [];
    const detectedColumns = detectColumns(headers);
    const referenceDate = new Date();
    const members = rows.map((row) => normalizeMember(row, detectedColumns, referenceDate));

    this.snapshot = {
      filePath: this.filePath,
      lastModified: stat.mtime.toISOString(),
      detectedColumns,
      members,
    };

    return this.snapshot;
  }

  getSnapshot(): MemberStoreSnapshot {
    return this.snapshot;
  }

  getMembers(): Member[] {
    return this.snapshot.members;
  }

  getStatus(): DataStatus {
    return {
      filePath: this.snapshot.filePath || this.filePath,
      lastModified: this.snapshot.lastModified,
      memberCount: this.snapshot.members.length,
      detectedColumns: this.snapshot.detectedColumns,
    };
  }
}
