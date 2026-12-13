import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  return process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'repairsaathi.db');
}

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  initSchema(db);
  seedIfEmpty(db);

  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      service_type TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      appointment_at TEXT,
      estimated_cost REAL NOT NULL DEFAULT 0,
      final_cost REAL,
      status TEXT NOT NULL DEFAULT 'New' CHECK(status IN ('New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      amount REAL NOT NULL CHECK(amount > 0),
      method TEXT NOT NULL DEFAULT 'Cash',
      idempotency_key TEXT UNIQUE,
      notes TEXT NOT NULL DEFAULT '',
      paid_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      business_name TEXT NOT NULL DEFAULT 'Saathi Repair Services',
      owner_name TEXT NOT NULL DEFAULT 'Rajesh Kumar',
      business_type TEXT NOT NULL DEFAULT 'AC, Appliance & Electrical Repair',
      phone TEXT NOT NULL DEFAULT '+91 98200 11223',
      preferred_language TEXT NOT NULL DEFAULT 'hinglish',
      response_language TEXT NOT NULL DEFAULT 'hinglish',
      currency TEXT NOT NULL DEFAULT 'INR',
      voice_tts_enabled INTEGER NOT NULL DEFAULT 1,
      voice_auto_confirm INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      entity_type TEXT,
      entity_id INTEGER,
      summary TEXT NOT NULL,
      voice_transcript TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_jobs_customer_id ON jobs(customer_id);
    CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
    CREATE INDEX IF NOT EXISTS idx_jobs_appointment ON jobs(appointment_at);
    CREATE TABLE IF NOT EXISTS voice_update_drafts (
      draft_id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE,
      job_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      field TEXT NOT NULL,
      existing_value TEXT NOT NULL,
      proposed_value TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('confirmed', 'cancelled')),
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_payments_customer_id ON payments(customer_id);
    CREATE INDEX IF NOT EXISTS idx_payments_job_id ON payments(job_id);
  `);
}

function toLocalIsoWithOffset(date: Date): string {
  // Returns ISO timestamp in +05:30 IST so date queries align with Indian users
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const ist = new Date(date.getTime() + istOffsetMs);
  return ist.toISOString().replace('Z', '+05:30');
}

function dayAtIst(dayOffset: number, hour: number, minute = 0): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const nowIst = new Date(now.getTime() + istOffsetMs);
  nowIst.setUTCDate(nowIst.getUTCDate() + dayOffset);
  nowIst.setUTCHours(hour, minute, 0, 0);
  return nowIst.toISOString().replace('Z', '+05:30');
}

export function seedIfEmpty(db: DatabaseSync): void {
  const settingsCount = db.prepare('SELECT COUNT(*) as count FROM settings').get() as { count: number };
  const nowIso = toLocalIsoWithOffset(new Date());

  if (settingsCount.count === 0) {
    db.prepare(`
      INSERT INTO settings (id, business_name, owner_name, business_type, phone, preferred_language, response_language, currency, voice_tts_enabled, voice_auto_confirm, updated_at)
      VALUES (1, 'Saathi Repair Services', 'Rajesh Vishwakarma', 'AC, Appliance & Electrical Repair', '+91 98200 11223', 'hinglish', 'hinglish', 'INR', 1, 0, ?)
    `).run(nowIso);
  }

  const customerCount = db.prepare('SELECT COUNT(*) as count FROM customers').get() as { count: number };
  if (customerCount.count > 0) {
    return;
  }

  seedSampleData(db);
}

export function resetAndSeedSampleData(db: DatabaseSync): void {
  db.exec(`
    DELETE FROM voice_update_drafts;
    DELETE FROM activity_logs;
    DELETE FROM payments;
    DELETE FROM jobs;
    DELETE FROM customers;
    DELETE FROM sqlite_sequence WHERE name IN ('customers', 'jobs', 'payments', 'activity_logs');
  `);
  seedSampleData(db);
  const nowIso = toLocalIsoWithOffset(new Date());
  db.prepare(`
    INSERT INTO activity_logs (type, entity_type, entity_id, summary, voice_transcript, created_at)
    VALUES ('demo_reset', 'system', NULL, 'Demo sample records reset for presentation', NULL, ?)
  `).run(nowIso);
}

export function seedSampleData(db: DatabaseSync): void {
  const now = new Date();
  const nowIso = toLocalIsoWithOffset(now);
  const twoDaysAgo = dayAtIst(-2, 14, 0);
  const yesterday = dayAtIst(-1, 16, 30);

  const insertCustomer = db.prepare(`
    INSERT INTO customers (name, phone, address, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  // Intentionally avoid creating "Rahul" in seed data so the live hackathon demo
  // ("Rahul ka AC repair job add karo...") creates Rahul fresh without duplicate conflict.
  const c1 = Number(insertCustomer.run('Ramesh Sharma', '98201 44510', 'Flat 302, Sai Krupa Apts, Andheri West', 'Prefers morning visits before 12 PM', twoDaysAgo, twoDaysAgo).lastInsertRowid);
  const c2 = Number(insertCustomer.run('Priya Kulkarni', '97654 22190', 'B-14, Kothrud Society, Pune', 'LG front-load washing machine regular service', twoDaysAgo, twoDaysAgo).lastInsertRowid);
  const c3 = Number(insertCustomer.run('Suresh Verma', '98112 77834', 'Shop 7, Laxmi Market, Dadar', 'Commercial split AC unit', yesterday, yesterday).lastInsertRowid);
  const c4 = Number(insertCustomer.run('Anita Joshi', '99304 55120', '204, Gulmohar Heights, Thane', 'Inverter and main MCB panel', yesterday, yesterday).lastInsertRowid);
  const c5 = Number(insertCustomer.run('Vikram Patil', '98923 60411', 'Row House 5, Vashi Sector 9', 'Double door refrigerator cooling check', nowIso, nowIso).lastInsertRowid);

  const insertJob = db.prepare(`
    INSERT INTO jobs (customer_id, service_type, description, appointment_at, estimated_cost, final_cost, status, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // Today's jobs
  const j1 = Number(insertJob.run(c1, 'Kitchen Tap & Pipeline Repair', 'Replaced leaking mixer cartridge and checked water pressure', dayAtIst(0, 10, 30), 800, 850, 'Completed', 'Parts replaced: brass spindle', yesterday, nowIso).lastInsertRowid);
  const j2 = Number(insertJob.run(c2, 'Washing Machine Drum Inspection', 'Drain pump cleaning and spin vibration check', dayAtIst(0, 14, 0), 1200, null, 'In Progress', 'Customer asked to call 15 mins prior', yesterday, nowIso).lastInsertRowid);
  const j3 = Number(insertJob.run(c5, 'Refrigerator Cooling Check', 'Thermostat and compressor relay diagnostic', dayAtIst(0, 17, 30), 950, null, 'Scheduled', 'Evening slot confirmed', nowIso, nowIso).lastInsertRowid);

  // Tomorrow's jobs
  const j4 = Number(insertJob.run(c4, 'Inverter Battery & MCB Wiring', 'Check inverter backup drop and replace burnt 32A MCB', dayAtIst(1, 10, 0), 1800, null, 'Scheduled', 'Carry 32A Havells MCB', nowIso, nowIso).lastInsertRowid);

  // Completed job with partial payment from yesterday
  const j5 = Number(insertJob.run(c3, 'Split AC Gas Refill & Servicing', 'Jet wash service and R32 refrigerant top-up', yesterday, 2200, 2200, 'Completed', 'Balance ₹1,000 promised via UPI', twoDaysAgo, yesterday).lastInsertRowid);

  const insertPayment = db.prepare(`
    INSERT INTO payments (job_id, customer_id, amount, method, idempotency_key, notes, paid_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  // j1 fully paid (850)
  insertPayment.run(j1, c1, 850, 'UPI', 'seed-pay-1', 'GPay received after work', nowIso, nowIso);
  // j5 partially paid (1200 out of 2200 -> 1000 pending)
  insertPayment.run(j5, c3, 1200, 'Cash', 'seed-pay-2', 'Advance cash paid at shop', yesterday, yesterday);
  // j2 advance paid (400 out of 1200 -> 800 pending)
  insertPayment.run(j2, c2, 400, 'UPI', 'seed-pay-3', 'Booking advance', yesterday, yesterday);

  const insertLog = db.prepare(`
    INSERT INTO activity_logs (type, entity_type, entity_id, summary, voice_transcript, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  insertLog.run('payment_recorded', 'payment', 1, 'Received ₹850 via UPI from Ramesh Sharma (Kitchen Tap & Pipeline Repair)', null, nowIso);
  insertLog.run('job_updated', 'job', j2, 'Marked Priya Kulkarni job "Washing Machine Drum Inspection" as In Progress', null, nowIso);
  insertLog.run('job_created', 'job', j3, 'Scheduled Refrigerator Cooling Check for Vikram Patil today at 5:30 PM (Est. ₹950)', null, nowIso);
  insertLog.run('payment_recorded', 'payment', 2, 'Received ₹1,200 cash from Suresh Verma (₹1,000 balance pending)', null, yesterday);
  insertLog.run('job_created', 'job', j4, 'Scheduled Inverter Battery & MCB Wiring for Anita Joshi tomorrow at 10:00 AM', null, nowIso);
}
