import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { config } from "./config.js";
import { refreshMembersFromDtb } from "./dtb-download.js";
import { MembersStore } from "./members-store.js";
import {
  birthdaysBetween,
  filterMembers,
  getMember,
  listMembers,
  memberStatistics,
  roundBirthdays,
  searchMembers,
} from "./queries.js";

const server = new McpServer({
  name: "dtb-members-mcp",
  version: "0.1.0",
});

const store = new MembersStore(config.membersFilePath);

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(error: unknown) {
  const message = error instanceof Error ? error.message : "Unbekannter Fehler";
  return jsonResult({ ok: false, error: message });
}

server.registerTool(
  "get_data_status",
  {
    description:
      "Gibt zurück, welche lokale CSV-/Excel-Datei geladen ist, wann sie zuletzt geändert wurde, wie viele Mitglieder enthalten sind und welche Spalten erkannt wurden.",
    inputSchema: {},
  },
  async () => jsonResult(store.getStatus()),
);

server.registerTool(
  "list_members",
  {
    description: "Listet Mitglieder, optional mit Limit und Offset.",
    inputSchema: {
      limit: z.number().int().min(1).max(500).optional(),
      offset: z.number().int().min(0).optional(),
    },
  },
  async (input) => jsonResult(listMembers(store.getMembers(), input)),
);

server.registerTool(
  "search_members",
  {
    description: "Sucht Mitglieder nach Freitext über Name, Vorname, E-Mail, Ort und Mitgliedsnummer.",
    inputSchema: {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(500).optional(),
    },
  },
  async (input) => jsonResult(searchMembers(store.getMembers(), input)),
);

server.registerTool(
  "get_member",
  {
    description: "Sucht ein einzelnes Mitglied möglichst eindeutig nach Mitgliedsnummer, E-Mail oder Name.",
    inputSchema: {
      memberId: z.string().optional(),
      email: z.string().optional(),
      name: z.string().optional(),
    },
  },
  async (input) => jsonResult(getMember(store.getMembers(), input)),
);

server.registerTool(
  "filter_members",
  {
    description: "Filtert Mitglieder nach Alter, Geschlecht, Status, Ort, Eintrittsdatum, Austrittsdatum, Mannschaft oder Lizenz.",
    inputSchema: {
      minAge: z.number().int().min(0).optional(),
      maxAge: z.number().int().min(0).optional(),
      gender: z.string().optional(),
      status: z.string().optional(),
      city: z.string().optional(),
      team: z.string().optional(),
      license: z.string().optional(),
      entryDateFrom: z.string().optional(),
      entryDateTo: z.string().optional(),
      includeInactive: z.boolean().optional(),
      limit: z.number().int().min(1).max(500).optional(),
    },
  },
  async (input) => jsonResult(filterMembers(store.getMembers(), input)),
);

server.registerTool(
  "round_birthdays",
  {
    description: "Findet Mitglieder mit runden Geburtstagen in einem bestimmten Jahr.",
    inputSchema: {
      year: z.number().int().min(1900).max(2200),
      ages: z.array(z.number().int().min(0).max(130)).optional(),
    },
  },
  async (input) => jsonResult(roundBirthdays(store.getMembers(), input)),
);

server.registerTool(
  "birthdays_between",
  {
    description: "Findet Geburtstage in einem Datumsbereich. Datumsformat: YYYY-MM-DD.",
    inputSchema: {
      from: z.string(),
      to: z.string(),
    },
  },
  async (input) => {
    try {
      return jsonResult(birthdaysBetween(store.getMembers(), input));
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "member_statistics",
  {
    description: "Erzeugt einfache Mitgliederstatistiken.",
    inputSchema: {
      referenceDate: z.string().optional(),
    },
  },
  async (input) => {
    try {
      return jsonResult(memberStatistics(store.getMembers(), input));
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "reload_local_file",
  {
    description: "Lädt die konfigurierte lokale CSV-/Excel-Datei neu ein.",
    inputSchema: {},
  },
  async () => {
    try {
      await store.load();
      return jsonResult({ ok: true, ...store.getStatus() });
    } catch (error) {
      return errorResult(error);
    }
  },
);

server.registerTool(
  "refresh_members_from_dtb",
  {
    description:
      "Defensiver Platzhalter für späteren Playwright-Login bei dtb.liga.nu. Führt keinen automatischen Download aus, solange konkrete Selektoren fehlen.",
    inputSchema: {
      headless: z.boolean().optional(),
    },
  },
  async (input) => {
    try {
      return jsonResult(await refreshMembersFromDtb(input));
    } catch (error) {
      return errorResult(error);
    }
  },
);

async function main() {
  await store.load();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "Unbekannter Startfehler";
  process.stderr.write(`dtb-members-mcp konnte nicht starten: ${message}\n`);
  process.exit(1);
});
