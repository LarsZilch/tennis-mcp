import {
  addYears,
  compareAsc,
  differenceInYears,
  getDate,
  getMonth,
  isAfter,
  isBefore,
  isValid,
  parseISO,
  setYear,
} from "date-fns";
import { parseDateValue } from "./members-store.js";
import type { Member } from "./types.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const ROUND_BIRTHDAY_AGES = [18, 30, 40, 50, 60, 65, 70, 75, 80, 85, 90];

function limitValue(limit?: number): number {
  return Math.min(Math.max(limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
}

function normalizeText(value?: string): string {
  return (value ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim();
}

function memberSearchText(member: Member): string {
  return normalizeText(
    [member.fullName, member.firstName, member.lastName, member.email, member.city, member.memberId].join(" "),
  );
}

function isInactive(member: Member): boolean {
  const status = normalizeText(member.status);
  return Boolean(member.exitDate) || ["inaktiv", "inactive", "ausgetreten", "beendet", "gekundigt"].includes(status);
}

function dateWithin(value: string | undefined, from?: string, to?: string): boolean {
  if (!from && !to) return true;
  const parsed = parseDateValue(value);
  if (!parsed) return false;
  const fromDate = from ? parseDateValue(from) : undefined;
  const toDate = to ? parseDateValue(to) : undefined;

  if (fromDate && isBefore(parsed, fromDate)) return false;
  if (toDate && isAfter(parsed, toDate)) return false;
  return true;
}

function ageAt(member: Member, referenceDate: Date): number | undefined {
  const birthDate = parseDateValue(member.birthDate);
  return birthDate ? differenceInYears(referenceDate, birthDate) : undefined;
}

export function listMembers(members: Member[], input: { limit?: number; offset?: number }) {
  const offset = Math.max(input.offset ?? 0, 0);
  return {
    total: members.length,
    limit: limitValue(input.limit),
    offset,
    members: members.slice(offset, offset + limitValue(input.limit)),
  };
}

export function searchMembers(members: Member[], input: { query: string; limit?: number }) {
  const query = normalizeText(input.query);
  const results = members.filter((member) => memberSearchText(member).includes(query)).slice(0, limitValue(input.limit));

  return {
    query: input.query,
    count: results.length,
    members: results,
  };
}

export function getMember(
  members: Member[],
  input: { memberId?: string; email?: string; name?: string },
): { matchCount: number; member?: Member; matches?: Member[] } {
  const memberId = normalizeText(input.memberId);
  const email = normalizeText(input.email);
  const name = normalizeText(input.name);
  let matches = members;

  if (memberId) {
    matches = matches.filter((member) => normalizeText(member.memberId) === memberId);
  }
  if (email) {
    matches = matches.filter((member) => normalizeText(member.email) === email);
  }
  if (name) {
    matches = matches.filter((member) => normalizeText(member.fullName).includes(name));
  }

  if (matches.length === 1) {
    return { matchCount: 1, member: matches[0] };
  }

  return { matchCount: matches.length, matches: matches.slice(0, 25) };
}

export function filterMembers(
  members: Member[],
  input: {
    minAge?: number;
    maxAge?: number;
    gender?: string;
    status?: string;
    city?: string;
    team?: string;
    license?: string;
    entryDateFrom?: string;
    entryDateTo?: string;
    includeInactive?: boolean;
    limit?: number;
  },
) {
  const gender = normalizeText(input.gender);
  const status = normalizeText(input.status);
  const city = normalizeText(input.city);
  const team = normalizeText(input.team);
  const license = normalizeText(input.license);

  const filtered = members
    .filter((member) => input.includeInactive || !isInactive(member))
    .filter((member) => input.minAge === undefined || (member.age !== undefined && member.age >= input.minAge))
    .filter((member) => input.maxAge === undefined || (member.age !== undefined && member.age <= input.maxAge))
    .filter((member) => !gender || normalizeText(member.gender) === gender)
    .filter((member) => !status || normalizeText(member.status).includes(status))
    .filter((member) => !city || normalizeText(member.city).includes(city))
    .filter((member) => !team || normalizeText(member.team).includes(team))
    .filter((member) => !license || normalizeText(member.license).includes(license))
    .filter((member) => dateWithin(member.entryDate, input.entryDateFrom, input.entryDateTo))
    .slice(0, limitValue(input.limit));

  return {
    count: filtered.length,
    members: filtered,
  };
}

export function roundBirthdays(members: Member[], input: { year: number; ages?: number[] }) {
  const ages = input.ages && input.ages.length > 0 ? input.ages : ROUND_BIRTHDAY_AGES;
  const results = members
    .map((member) => {
      const birthDate = parseDateValue(member.birthDate);
      if (!birthDate) return undefined;
      const ageInYear = input.year - birthDate.getFullYear();
      if (!ages.includes(ageInYear)) return undefined;
      const birthdayInYear = setYear(birthDate, input.year);

      return {
        fullName: member.fullName,
        birthDate: member.birthDate,
        birthdayInYear: birthdayInYear.toISOString().slice(0, 10),
        ageInYear,
        gender: member.gender,
        email: member.email,
      };
    })
    .filter((member): member is NonNullable<typeof member> => Boolean(member))
    .sort((a, b) => a.birthdayInYear.localeCompare(b.birthdayInYear));

  return {
    year: input.year,
    ages,
    count: results.length,
    members: results,
  };
}

function birthdayOccurrenceInRange(birthDate: Date, from: Date, to: Date): Date | undefined {
  for (let year = from.getFullYear(); year <= to.getFullYear(); year += 1) {
    let occurrence = setYear(birthDate, year);
    if (getMonth(birthDate) === 1 && getDate(birthDate) === 29 && !isValid(occurrence)) {
      occurrence = addYears(new Date(year, 1, 28), 0);
    }
    if ((compareAsc(occurrence, from) >= 0 || occurrence.toDateString() === from.toDateString()) && compareAsc(occurrence, to) <= 0) {
      return occurrence;
    }
  }

  return undefined;
}

export function birthdaysBetween(members: Member[], input: { from: string; to: string }) {
  const from = parseISO(input.from);
  const to = parseISO(input.to);
  if (!isValid(from) || !isValid(to) || isAfter(from, to)) {
    throw new Error("from und to müssen gültige Datumswerte im Format YYYY-MM-DD sein, from darf nicht nach to liegen.");
  }

  const results = members
    .map((member) => {
      const birthDate = parseDateValue(member.birthDate);
      if (!birthDate) return undefined;
      const occurrence = birthdayOccurrenceInRange(birthDate, from, to);
      if (!occurrence) return undefined;

      return {
        fullName: member.fullName,
        birthDate: member.birthDate,
        birthday: occurrence.toISOString().slice(0, 10),
        age: differenceInYears(occurrence, birthDate),
        gender: member.gender,
        email: member.email,
      };
    })
    .filter((member): member is NonNullable<typeof member> => Boolean(member))
    .sort((a, b) => a.birthday.localeCompare(b.birthday));

  return {
    from: input.from,
    to: input.to,
    count: results.length,
    members: results,
  };
}

export function memberStatistics(members: Member[], input: { referenceDate?: string }) {
  const referenceDate = input.referenceDate ? parseDateValue(input.referenceDate) : new Date();
  if (!referenceDate) {
    throw new Error("referenceDate muss ein gültiges Datum sein.");
  }

  const ageGroups: Record<string, number> = {
    "0-6": 0,
    "7-13": 0,
    "14-17": 0,
    "18-29": 0,
    "30-39": 0,
    "40-49": 0,
    "50-59": 0,
    "60-69": 0,
    "70+": 0,
    unknown: 0,
  };
  const byGender: Record<string, number> = {};
  let active = 0;
  let inactive = 0;
  let youthUnder18 = 0;
  let adults18Plus = 0;

  for (const member of members) {
    if (isInactive(member)) inactive += 1;
    else active += 1;

    const gender = member.gender || "unknown";
    byGender[gender] = (byGender[gender] ?? 0) + 1;

    const age = ageAt(member, referenceDate);
    if (age === undefined) {
      ageGroups.unknown += 1;
    } else if (age <= 6) ageGroups["0-6"] += 1;
    else if (age <= 13) ageGroups["7-13"] += 1;
    else if (age <= 17) ageGroups["14-17"] += 1;
    else if (age <= 29) ageGroups["18-29"] += 1;
    else if (age <= 39) ageGroups["30-39"] += 1;
    else if (age <= 49) ageGroups["40-49"] += 1;
    else if (age <= 59) ageGroups["50-59"] += 1;
    else if (age <= 69) ageGroups["60-69"] += 1;
    else ageGroups["70+"] += 1;

    if (age !== undefined && age < 18) youthUnder18 += 1;
    if (age !== undefined && age >= 18) adults18Plus += 1;
  }

  return {
    referenceDate: referenceDate.toISOString().slice(0, 10),
    total: members.length,
    active,
    inactive,
    byGender,
    ageGroups,
    youthUnder18,
    adults18Plus,
  };
}
