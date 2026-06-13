import path from "node:path";
import dotenv from "dotenv";

dotenv.config();

const projectRoot = process.cwd();

function resolveFromProject(value: string): string {
  return path.isAbsolute(value) ? value : path.resolve(projectRoot, value);
}

export const config = {
  membersFilePath: resolveFromProject(
    process.env.MEMBERS_FILE_PATH ?? "./data/mitglieder.csv",
  ),
  archiveDir: resolveFromProject(process.env.ARCHIVE_DIR ?? "./data/archive"),
  downloadDir: resolveFromProject(process.env.DOWNLOAD_DIR ?? "./data/downloads"),
  dtbUsername: process.env.DTB_USERNAME,
  dtbPassword: process.env.DTB_PASSWORD,
  dtbLoginUrl: process.env.DTB_LOGIN_URL ?? "https://dtb.liga.nu",
  dtbMembersUrl: process.env.DTB_MEMBERS_URL,
};
