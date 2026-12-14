import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { METHOD_VERSION, type Analysis, type HistoryItem } from '../shared/types'

/**
 * Saved analyses, in SQLite (the `node:sqlite` module built into Node.js: no extra dependency).
 * One table; the full result is kept as JSON, the columns used for lists and look-ups are copied out.
 *
 * File: .carbonscope/carbonscope.db, or CARBONSCOPE_DB (":memory:" in the tests).
 */

/** A page analyzed less than 7 days ago is served from the saved result. */
export const CACHE_DAYS = 7

let db: DatabaseSync | null = null

function open(): DatabaseSync {
  if (db) return db
  const file = process.env.CARBONSCOPE_DB ?? '.carbonscope/carbonscope.db'
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true })
  db = new DatabaseSync(file)
  db.exec(`
    CREATE TABLE IF NOT EXISTS analyses (
      id             TEXT PRIMARY KEY,
      requested_url  TEXT NOT NULL,
      url            TEXT NOT NULL,
      host           TEXT NOT NULL,
      analyzed_at    TEXT NOT NULL,
      method_version INTEGER NOT NULL,
      grams          REAL NOT NULL,
      bytes          INTEGER NOT NULL,
      rating         TEXT NOT NULL,
      data           TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS analyses_by_url ON analyses (requested_url, analyzed_at);
  `)
  return db
}

export function saveAnalysis(a: Analysis) {
  open().prepare('INSERT INTO analyses VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(a.id, a.requestedUrl, a.url, a.host, a.analyzedAt, a.methodVersion, a.estimate.grams, a.bytes, a.estimate.rating, JSON.stringify(a))
}

export function getAnalysis(id: string): Analysis | null {
  const row = open().prepare('SELECT data FROM analyses WHERE id = ?').get(id) as { data: string } | undefined
  return row ? JSON.parse(row.data) : null
}

/** Latest analysis of this address made with the current method in the last CACHE_DAYS days. */
export function findRecent(requestedUrl: string): Analysis | null {
  const since = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString()
  const row = open().prepare(`SELECT data FROM analyses WHERE requested_url = ? AND method_version = ? AND analyzed_at >= ?
    ORDER BY analyzed_at DESC LIMIT 1`).get(requestedUrl, METHOD_VERSION, since) as { data: string } | undefined
  return row ? JSON.parse(row.data) : null
}

export function listHistory(limit = 200): HistoryItem[] {
  return open().prepare(`SELECT id, url, host, analyzed_at AS analyzedAt, method_version AS methodVersion, grams, bytes, rating
    FROM analyses ORDER BY analyzed_at DESC LIMIT ?`).all(limit) as unknown as HistoryItem[]
}

export function deleteAnalysis(id: string): boolean {
  return Number(open().prepare('DELETE FROM analyses WHERE id = ?').run(id).changes) > 0
}
