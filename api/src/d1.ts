import type { Database as SqliteDb, Statement } from 'better-sqlite3'

export interface D1Result<T> {
  results: T[]
  success: boolean
}
export interface D1Stmt {
  bind(...values: unknown[]): D1Stmt
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>
  first<T = unknown>(): Promise<T | null>
  run(): Promise<D1Result<unknown>>
}
export interface D1Database {
  prepare(query: string): D1Stmt
  batch(statements: D1Stmt[]): Promise<D1Result<unknown>[]>
  exec(query: string): Promise<unknown>
}

/** A tiny D1-shaped facade over better-sqlite3 so the API code stays runtime-neutral. */
export function d1FromSqlite(db: SqliteDb): D1Database {
  class Bound implements D1Stmt {
    constructor(
      private readonly db: SqliteDb,
      private readonly query: string,
      private readonly values: unknown[] = [],
    ) {}

    bind(...values: unknown[]): D1Stmt {
      return new Bound(this.db, this.query, values.map((v) => (v === undefined ? null : v)))
    }

    private statement(): Statement {
      return this.db.prepare(this.query)
    }

    async all<T>(): Promise<D1Result<T>> {
      const rows = this.statement().all(...this.values) as T[]
      return { results: rows, success: true }
    }

    async first<T>(): Promise<T | null> {
      const row = this.statement().get(...this.values) as T | undefined
      return row ?? null
    }

    async run(): Promise<D1Result<unknown>> {
      this.statement().run(...this.values)
      return { results: [], success: true }
    }
  }

  return {
    prepare: (query: string) => new Bound(db, query),
    batch: async (statements: D1Stmt[]) => {
      const run = db.transaction(() => {
        for (const s of statements) {
          const anyStmt = s as unknown as { statement: () => Statement; values: unknown[] }
          anyStmt.statement().run(...anyStmt.values)
        }
      })
      run()
      return statements.map(() => ({ results: [], success: true }))
    },
    exec: async (query: string) => db.exec(query),
  }
}
