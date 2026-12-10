/**
 * expo-sqlite for Resonus Desktop. The database is a real SQLite in Rust
 * (desktop/src-tauri/src/db.rs); expo-sqlite's own web build needs OPFS and
 * SharedArrayBuffer, which the WebView does not have.
 *
 * Only the async API Resonus uses is here.
 */
import { invoke } from '@tauri-apps/api/core';

type Bind = string | number | boolean | null | Uint8Array;
type BindParams = Bind[];
type RunResult = { changes: number; lastInsertRowId: number };

/** `run(sql, [a, b])`, `run(sql, a, b)` and `run(sql)` all mean the same. */
function normalize(params: unknown[]): unknown[] {
  const list = params.length === 1 && Array.isArray(params[0]) ? (params[0] as unknown[]) : params;
  return list.map((v) => (v instanceof Uint8Array ? Array.from(v) : v === undefined ? null : v));
}

export class SQLiteDatabase {
  /** Transactions queue behind each other; plain queries do not wait. */
  private transactions: Promise<unknown> = Promise.resolve();

  constructor(
    private id: number,
    readonly databasePath: string,
  ) {}

  async execAsync(source: string): Promise<void> {
    await invoke('db_exec', { id: this.id, sql: source });
  }

  async runAsync(source: string, ...params: unknown[]): Promise<RunResult> {
    return invoke<RunResult>('db_run', { id: this.id, sql: source, params: normalize(params) });
  }

  async getAllAsync<T = unknown>(source: string, ...params: unknown[]): Promise<T[]> {
    return invoke<T[]>('db_query', {
      id: this.id,
      sql: source,
      params: normalize(params),
      first: false,
    });
  }

  async getFirstAsync<T = unknown>(source: string, ...params: unknown[]): Promise<T | null> {
    const rows = await invoke<T[]>('db_query', {
      id: this.id,
      sql: source,
      params: normalize(params),
      first: true,
    });
    return rows[0] ?? null;
  }

  async withTransactionAsync(task: () => Promise<void>): Promise<void> {
    const run = async () => {
      await this.execAsync('BEGIN');
      try {
        await task();
      } catch (e) {
        await this.execAsync('ROLLBACK').catch(() => {});
        throw e;
      }
      await this.execAsync('COMMIT');
    };
    const next = this.transactions.then(run, run);
    this.transactions = next.catch(() => {});
    return next;
  }

  withExclusiveTransactionAsync(task: () => Promise<void>): Promise<void> {
    return this.withTransactionAsync(task);
  }

  async closeAsync(): Promise<void> {
    await invoke('db_close', { id: this.id });
  }
}

export async function openDatabaseAsync(
  databaseName: string,
  _options?: unknown,
  directory?: string,
): Promise<SQLiteDatabase> {
  const dir = directory ?? `${window.__RESONUS__?.documentDir ?? '/tmp'}SQLite`;
  const id = await invoke<number>('db_open', { name: databaseName, dir });
  return new SQLiteDatabase(id, `${dir}/${databaseName}`);
}

export type { BindParams, RunResult };
