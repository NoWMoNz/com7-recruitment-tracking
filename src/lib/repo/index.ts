import "server-only";
import { cache } from "react";
import { sheetId, sheetsValuesApi } from "@/lib/sheets/client";
import { TABS } from "@/lib/sheets/schema";
import { fixtures } from "./fixtures";
import { MemoryRepo } from "./memory-repo";
import { invalidateTab, readTabsCached } from "./next-cache";
import { SheetsRepo } from "./sheets-repo";
import type { Repo } from "./types";

const globalForRepo = globalThis as unknown as { __repo?: Repo; __repoSchema?: string };
const REPO_METHODS: (keyof Repo)[] = ["list", "getFresh", "append", "update", "updateMany", "listNumbered", "updateAt", "removeAt", "remove", "invalidate"];
/**
 * The tabs' columns: a repo made under other columns parses rows by its old schema, so it is replaced. The
 * leading tag does the same for a repo that still shares reads between requests.
 */
const SCHEMA = JSON.stringify(["reads-per-render", ...Object.values(TABS).map((t) => t.columns.map((c) => `${c.key}:${c.type}`))]);

/** One object per render (React `cache` is per request); a new one on each call outside a render. */
const requestScope = cache((): object => ({}));

/** DATA_SOURCE=sheets uses Google Sheets; anything else uses the in-memory demo data. */
export function getRepo(): Repo {
  // The instance is kept on globalThis so dev hot-reloads don't wipe the demo data. One made by an older copy
  // of the code (before a method or a column was added) is replaced. Checked by shape, not instanceof: Server Actions
  // and page rendering load separate copies of this module, so instanceof would make them replace each other's repo.
  const current = globalForRepo.__repo as Partial<Repo> | undefined;
  if (!current || globalForRepo.__repoSchema !== SCHEMA || REPO_METHODS.some((m) => typeof current[m] !== "function")) {
    globalForRepo.__repoSchema = SCHEMA;
    globalForRepo.__repo =
      process.env.DATA_SOURCE === "sheets"
        ? new SheetsRepo({
            api: sheetsValuesApi(),
            sheetId: sheetId(),
            readCachedMany: readTabsCached,
            invalidate: invalidateTab,
            requestScope,
          })
        : new MemoryRepo(fixtures);
  }
  return globalForRepo.__repo!;
}

export * from "./types";
