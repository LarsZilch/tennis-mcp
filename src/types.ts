export type Member = {
  memberId?: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  gender?: string;
  birthDate?: string;
  age?: number;
  entryDate?: string;
  exitDate?: string;
  status?: string;
  email?: string;
  phone?: string;
  street?: string;
  zip?: string;
  city?: string;
  team?: string;
  license?: string;
  role?: string;
  raw: Record<string, string>;
};

export type DetectedColumns = Partial<Record<keyof Omit<Member, "raw" | "age" | "fullName">, string>>;

export type DataStatus = {
  filePath: string;
  lastModified?: string;
  memberCount: number;
  detectedColumns: DetectedColumns;
};

export type MemberStoreSnapshot = {
  filePath: string;
  lastModified?: string;
  detectedColumns: DetectedColumns;
  members: Member[];
};
