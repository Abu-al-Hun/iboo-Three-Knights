const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const SCHEMA_VERSION = 2;

const DEFAULT_SERVICES = [
  { id: "pilot", name: "Pilot Service", price: 50, currency: "USD", enabled: true },
  { id: "farming", name: "Resource Farming", price: 30, currency: "USD", enabled: true },
  { id: "dailies", name: "Daily Missions", price: 20, currency: "USD", enabled: true },
  { id: "events", name: "Events Completion", price: 25, currency: "USD", enabled: true },
  { id: "bosses", name: "Boss Runs", price: 15, currency: "USD", enabled: true },
  { id: "accounts", name: "Account Leveling", price: 60, currency: "USD", enabled: true },
];

function createDatabase(rootDir) {
  const dbDir = process.env.DATABASE_DIR
    ? path.resolve(process.env.DATABASE_DIR)
    : path.join(rootDir, "database");
  const uploadsDir = path.join(dbDir, "uploads", "products");
  const backupsDir = path.join(dbDir, "backups");

  const files = {
    config: path.join(dbDir, "config.json"),
    products: path.join(dbDir, "products.json"),
    subscribers: path.join(dbDir, "subscribers.json"),
    services: path.join(dbDir, "services.json"),
    apiKeys: path.join(dbDir, "api-keys.json"),
  };

  for (const dir of [dbDir, uploadsDir, backupsDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  function copyIfMissing(src, dest) {
    try {
      if (fs.existsSync(src) && !fs.existsSync(dest)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
        return true;
      }
    } catch (err) {
      console.warn(`[DB] Could not migrate ${src} -> ${dest}:`, err.message);
    }
    return false;
  }

  function copyDirIfMissing(srcDir, destDir) {
    if (!fs.existsSync(srcDir)) return;
    try {
      const entries = fs.readdirSync(srcDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        copyIfMissing(path.join(srcDir, entry.name), path.join(destDir, entry.name));
      }
    } catch (err) {
      console.warn(`[DB] Could not migrate folder ${srcDir}:`, err.message);
    }
  }

  // Non-destructive one-time migration from legacy locations into unified database/ folder
  copyIfMissing(path.join(rootDir, "config", "config.json"), files.config);
  copyIfMissing(path.join(rootDir, "data", "products.json"), files.products);
  copyIfMissing(path.join(rootDir, "data", "subscribers.json"), files.subscribers);
  copyIfMissing(path.join(rootDir, "data", "api-keys.json"), files.apiKeys);
  copyDirIfMissing(path.join(rootDir, "uploads", "products"), uploadsDir);

  function readJSON(filePath, fallback = []) {
    try {
      return JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch {
      return fallback;
    }
  }

  function writeJSON(filePath, data) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const unique = `${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
    const tempPath = `${filePath}.${unique}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2) + "\n", "utf8");
    fs.renameSync(tempPath, filePath);
  }

  function readCollection(name) {
    const filePath = files[name];
    if (!filePath) throw new Error(`Unknown collection: ${name}`);
    const parsed = readJSON(filePath, []);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.items)) return parsed.items;
    return [];
  }

  function writeCollection(name, items) {
    const filePath = files[name];
    if (!filePath) throw new Error(`Unknown collection: ${name}`);
    writeJSON(filePath, Array.isArray(items) ? items : []);
  }

  // Ensure default services catalog exists inside database/services.json
  if (!fs.existsSync(files.services)) {
    writeCollection("services", DEFAULT_SERVICES);
  }

  function getStats() {
    let lastBackup = null;
    try {
      const backups = fs
        .readdirSync(backupsDir)
        .filter((f) => f.endsWith(".json"))
        .map((f) => ({
          name: f,
          mtime: fs.statSync(path.join(backupsDir, f)).mtime.toISOString(),
        }))
        .sort((a, b) => b.mtime.localeCompare(a.mtime));
      if (backups.length) lastBackup = backups[0];
    } catch {
      lastBackup = null;
    }

    let uploadCount = 0;
    try {
      uploadCount = fs.readdirSync(uploadsDir).filter((f) => !f.startsWith(".")).length;
    } catch {
      uploadCount = 0;
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      dataDir: dbDir,
      uploadsDir,
      backupsDir,
      uploadCount,
      collections: {
        products: readCollection("products").length,
        subscribers: readCollection("subscribers").length,
        services: readCollection("services").length,
        apiKeys: readCollection("apiKeys").length,
      },
      lastBackup,
    };
  }

  function exportSnapshot(publicSettings = {}) {
    return {
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      collections: {
        products: readCollection("products"),
        subscribers: readCollection("subscribers"),
        services: readCollection("services"),
        apiKeys: readCollection("apiKeys"),
      },
      settings: publicSettings,
    };
  }

  function createLocalBackup(prefix = "backup") {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const filename = `${prefix}-${stamp}.json`;
    const filePath = path.join(backupsDir, filename);
    writeJSON(filePath, exportSnapshot());
    return { filename, filePath };
  }

  function importSnapshot(payload) {
    if (!payload || typeof payload !== "object") {
      throw new Error("Invalid backup file format.");
    }

    const cols = payload.collections || payload;
    const products = Array.isArray(cols.products) ? cols.products : null;
    const subscribers = Array.isArray(cols.subscribers) ? cols.subscribers : null;
    const services = Array.isArray(cols.services) ? cols.services : null;
    const apiKeys = Array.isArray(cols.apiKeys) ? cols.apiKeys : null;

    if (!products && !subscribers && !services && !apiKeys) {
      throw new Error(
        "Backup file must contain at least one collection (products, subscribers, services, apiKeys).",
      );
    }

    const preBackup = createLocalBackup("pre-import");
    const imported = {};

    if (products) {
      writeCollection("products", products);
      imported.products = products.length;
    }
    if (subscribers) {
      writeCollection("subscribers", subscribers);
      imported.subscribers = subscribers.length;
    }
    if (services) {
      writeCollection("services", services);
      imported.services = services.length;
    }
    if (apiKeys) {
      writeCollection("apiKeys", apiKeys);
      imported.apiKeys = apiKeys.length;
    }

    return {
      preBackup: preBackup.filename,
      imported,
    };
  }

  return {
    SCHEMA_VERSION,
    DEFAULT_SERVICES,
    dataDir: dbDir,
    uploadsDir,
    backupsDir,
    files,
    readJSON,
    writeJSON,
    readCollection,
    writeCollection,
    getStats,
    exportSnapshot,
    createLocalBackup,
    importSnapshot,
  };
}

module.exports = { createDatabase, DEFAULT_SERVICES };
