// @ts-check
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * SQLite viene dentro de Node, asi que el sistema arranca sin instalar nada.
 * El esquema es portable: el mismo SQL corre en PostgreSQL para produccion.
 * @param {string} file ':memory:' para tests
 */
export function open(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA journal_mode = WAL');
  db.exec(readFileSync(join(here, 'schema.sql'), 'utf8'));
  return db;
}

/** Transaccion con rollback automatico: si algo falla, no queda nada a medias. */
export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ya deshecha */ }
    throw e;
  }
}

let counter = 0;
/** Identificador legible y ordenable en el tiempo. */
export function id(prefix = 'id') {
  counter = (counter + 1) % 0xffff;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36).padStart(3, '0')}${Math.floor(Math.random() * 0xfff).toString(36)}`;
}
