const express = require("express");
const session = require("express-session");
const passport = require("passport");
const DiscordStrategy = require("passport-discord").Strategy;
const multer = require("multer");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { createDatabase } = require("./lib/database");

const app = express();
const ROOT = __dirname;
const db = createDatabase(ROOT);

const configPath = db.files.config;
const productsPath = db.files.products;
const subscribersPath = db.files.subscribers;
const servicesPath = db.files.services;
const keysPath = db.files.apiKeys;
const languagesPath = path.join(ROOT, "languages");
const uploadsPath = db.uploadsDir;

const MAX_IMAGES = 8;
const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp"]);

const VALID_API_PERMISSIONS = [
  "products:read",
  "products:create",
  "products:update",
  "products:delete",
];

const ADMIN_PERMISSIONS = [
  "overview",
  "products",
  "subscribers",
  "api_keys",
  "admins",
  "settings",
];

const ADMIN_ROLE_PRESETS = {
  owner: [...ADMIN_PERMISSIONS],
  manager: ["overview", "products", "subscribers", "api_keys"],
  support: ["overview", "subscribers"],
  editor: ["overview", "products"],
};

const VALID_ADMIN_ROLES = ["owner", "manager", "support", "editor", "custom"];

const SUBSCRIBER_SERVICES = [
  "pilot",
  "farming",
  "dailies",
  "events",
  "bosses",
  "accounts",
];

const CURRENCIES = ["USD", "EGP", "SAR", "EUR", "AED"];

const NOTICE_KEYS = new Set([
  "notice_product_added",
  "notice_product_updated",
  "notice_product_deleted",
  "notice_admin_added",
  "notice_admin_updated",
  "notice_admin_deleted",
  "notice_key_created",
  "notice_key_revoked",
  "notice_subscriber_added",
  "notice_subscriber_updated",
  "notice_subscriber_deleted",
  "notice_subscriber_renewed",
  "notice_reminder_sent",
  "notice_dm_failed",
  "notice_service_saved",
  "notice_service_deleted",
  "notice_settings_saved",
  "notice_db_backup",
  "notice_db_imported",
]);

function getServices() {
  const list = db.readCollection("services");
  return list
    .filter((s) => s && typeof s === "object" && s.id && s.name)
    .map((s) => ({
      id:
        String(s.id)
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "") || "service",
      name: String(s.name).trim().slice(0, 80),
      price: Number.isFinite(Number(s.price))
        ? Math.max(0, Number(Number(s.price).toFixed(2)))
        : 0,
      currency: CURRENCIES.includes(s.currency) ? s.currency : "USD",
      enabled: s.enabled !== false,
    }));
}

function saveServices(services) {
  db.writeCollection("services", services);
}

function getServiceLabelMap(services = getServices()) {
  const map = {};
  for (const s of services) {
    map[s.id] = s.name;
  }
  return map;
}

function getServiceIds() {
  return getServices().map((s) => s.id);
}

async function sendDiscordDM(discordId, embed) {
  const currentConfig = getConfig();
  const botToken = (
    process.env.DISCORD_BOT_TOKEN ||
    currentConfig.discord.botToken ||
    ""
  ).trim();

  if (!botToken) {
    return { ok: false, reason: "bot_token_missing" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const channelRes = await fetch(
      "https://discord.com/api/v10/users/@me/channels",
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ recipient_id: String(discordId) }),
        signal: controller.signal,
      },
    );

    if (!channelRes.ok) {
      return { ok: false, reason: `channel_${channelRes.status}` };
    }

    const channel = await channelRes.json();
    const msgRes = await fetch(
      `https://discord.com/api/v10/channels/${channel.id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bot ${botToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ embeds: [embed] }),
        signal: controller.signal,
      },
    );

    if (!msgRes.ok) {
      return { ok: false, reason: `message_${msgRes.status}` };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err.name === "AbortError" ? "timeout" : "network",
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildSubscriptionEmbed(sub, type = "new") {
  const currentConfig = getConfig();
  const serviceMap = getServiceLabelMap();
  const allServices = [
    ...(sub.services || []).map((id) => serviceMap[id] || id),
    ...(sub.customServices || []),
  ];
  const profileUrl = `${currentConfig.siteUrl}/subscriber/${sub.discordId}`;

  const meta = {
    new: {
      title: "Three Knights — New Subscription Activated",
      color: 0x10b981,
    },
    renewed: { title: "Three Knights — Subscription Renewed", color: 0x3b82f6 },
    expiring_soon: {
      title: "Three Knights — Subscription Expiring Soon",
      color: 0xf59e0b,
    },
    expired: { title: "Three Knights — Subscription Expired", color: 0xef4444 },
  }[type] || { title: "Three Knights — Subscription Update", color: 0x3b82f6 };

  const startStr =
    new Date(sub.startedAt).toISOString().slice(0, 16).replace("T", " ") +
    " UTC";
  const endStr =
    new Date(sub.expiresAt).toISOString().slice(0, 16).replace("T", " ") +
    " UTC";

  const fields = [
    {
      name: "Services",
      value: allServices.length ? allServices.join(", ") : "—",
      inline: false,
    },
    { name: "Start Date", value: startStr, inline: true },
    { name: "End Date", value: endStr, inline: true },
    {
      name: "Remaining Time",
      value:
        sub.status === "expired"
          ? "Expired"
          : `${sub.daysRemaining}d ${sub.hoursRemaining}h`,
      inline: true,
    },
    {
      name: "Remaining Balance",
      value:
        sub.debt > 0
          ? `${sub.debt.toFixed(2)} ${sub.currency}`
          : "Paid in Full",
      inline: true,
    },
    {
      name: "Your Status Page",
      value: profileUrl,
      inline: false,
    },
  ];

  return {
    title: meta.title,
    color: meta.color,
    fields,
    timestamp: new Date().toISOString(),
    footer: { text: "Three Knights" },
  };
}

let expiryCheckRunning = false;
async function checkExpiringSubscriptionsAndNotify() {
  if (expiryCheckRunning) return;
  expiryCheckRunning = true;
  try {
    const subscribers = getSubscribers();
    let changed = false;

    for (const sub of subscribers) {
      if (
        (sub.status === "expiring_soon" || sub.status === "expired") &&
        sub.lastExpiryDmFor !== `${sub.status}:${sub.expiresAt}`
      ) {
        const result = await sendDiscordDM(
          sub.discordId,
          buildSubscriptionEmbed(sub, sub.status),
        );
        if (result.ok) {
          sub.lastExpiryDmFor = `${sub.status}:${sub.expiresAt}`;
          changed = true;
        }
      }
    }

    if (changed) {
      saveSubscribers(subscribers);
    }
  } catch (err) {
    console.warn("[DM] Expiry notification check error:", err.message);
  } finally {
    expiryCheckRunning = false;
  }
}

for (const dir of [
  path.dirname(configPath),
  path.dirname(productsPath),
  path.dirname(subscribersPath),
  path.dirname(keysPath),
  languagesPath,
  uploadsPath,
]) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJSON(file, fallback = []) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJSON(file, data) {
  const unique = `${process.pid}.${crypto.randomBytes(4).toString("hex")}`;
  const temporaryFile = `${file}.${unique}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(data, null, 2) + "\n", "utf8");
  fs.renameSync(temporaryFile, file);
}

function sanitizeSiteUrl(raw, fallbackPort = 3000) {
  const fallback = `http://localhost:${fallbackPort}`;
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return fallback;
    }
    return parsed.origin;
  } catch {
    return fallback;
  }
}

function getConfig() {
  const cfg = readJSON(configPath, {});
  const port = Number(cfg.port) || 3000;
  const siteUrl = sanitizeSiteUrl(process.env.SITE_URL || cfg.siteUrl, port);
  const discord = {
    clientId: "",
    clientSecret: "",
    callbackUrl: `${siteUrl}/auth/discord/callback`,
    botToken: "",
    ...(cfg.discord || {}),
  };

  return {
    port,
    siteUrl,
    defaultLanguage: "en",
    adminDiscordIds: [],
    admins: [],
    ...cfg,
    discord,
  };
}

function saveConfig(nextConfig) {
  writeJSON(configPath, nextConfig);
}

function normalizeAdminPermissions(role, customPermissions = []) {
  if (role === "owner") return [...ADMIN_PERMISSIONS];
  if (ADMIN_ROLE_PRESETS[role]) return [...ADMIN_ROLE_PRESETS[role]];
  const list = Array.isArray(customPermissions)
    ? customPermissions
    : customPermissions
      ? [customPermissions]
      : [];
  const filtered = [...new Set(list.map(String))].filter((perm) =>
    ADMIN_PERMISSIONS.includes(perm),
  );
  return filtered.length ? filtered : ["overview"];
}

function extractDiscordId(value) {
  if (typeof value === "string" || typeof value === "number") {
    const s = String(value).trim();
    return /^\d{17,20}$/.test(s) ? s : null;
  }
  if (value && typeof value === "object") {
    return extractDiscordId(value.id ?? value.discordId ?? null);
  }
  return null;
}

function getAdmins(cfg = getConfig()) {
  const map = new Map();

  if (Array.isArray(cfg.admins)) {
    for (const entry of cfg.admins) {
      if (!entry || typeof entry !== "object") continue;
      const id = extractDiscordId(entry.id ?? entry.discordId);
      if (!id) continue;
      const role = VALID_ADMIN_ROLES.includes(entry.role)
        ? entry.role
        : "custom";
      map.set(id, {
        id,
        role,
        permissions: normalizeAdminPermissions(role, entry.permissions),
      });
    }
  }

  // Backward compatibility: migrate any IDs only in adminDiscordIds as owners
  if (Array.isArray(cfg.adminDiscordIds)) {
    for (const rawId of cfg.adminDiscordIds) {
      const id = extractDiscordId(rawId);
      if (!id) continue;
      if (!map.has(id)) {
        map.set(id, {
          id,
          role: "owner",
          permissions: [...ADMIN_PERMISSIONS],
        });
      }
    }
  }

  return Array.from(map.values());
}

function saveAdmins(nextAdmins) {
  const cfg = getConfig();
  cfg.admins = nextAdmins;
  cfg.adminDiscordIds = nextAdmins.map((a) => a.id);
  saveConfig(cfg);
}

function getAdminRecord(userId, cfg = getConfig()) {
  if (!userId) return null;
  const target = String(userId);
  return getAdmins(cfg).find((a) => a.id === target) || null;
}

function hasAdminPerm(adminRecord, permission) {
  if (!adminRecord) return false;
  if (adminRecord.role === "owner") return true;
  return (adminRecord.permissions || []).includes(permission);
}

function firstAllowedSection(adminRecord) {
  if (!adminRecord) return "overview";
  const order = [
    ["overview", "overview"],
    ["products", "products"],
    ["subscribers", "subscriptions"],
    ["admins", "admins"],
    ["api_keys", "api-keys"],
    ["settings", "settings"],
  ];
  for (const [perm, section] of order) {
    if (hasAdminPerm(adminRecord, perm)) return section;
  }
  return "overview";
}

const config = getConfig();

const sessionSecret = process.env.SESSION_SECRET || config.sessionSecret || "";
if (!sessionSecret || sessionSecret === "REPLACE_WITH_A_LONG_RANDOM_SECRET") {
  console.warn(
    "[WARN] sessionSecret is missing or using the default placeholder. Set SESSION_SECRET or update config/config.json.",
  );
}
const effectiveSessionSecret =
  sessionSecret && sessionSecret !== "REPLACE_WITH_A_LONG_RANDOM_SECRET"
    ? sessionSecret
    : crypto.randomBytes(32).toString("hex");

function normalizeImageUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\/uploads\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

function sanitizeImageUrls(images) {
  if (!Array.isArray(images)) {
    throw new Error("Images must be an array of valid URLs.");
  }

  const sanitized = [];
  for (const item of images) {
    const valid = normalizeImageUrl(item);
    if (!valid) {
      throw new Error(
        "Invalid image URL. Only http(s) and /uploads/ URLs are allowed.",
      );
    }
    sanitized.push(valid);
  }

  return sanitized;
}

function computeDiscountState(price, discount, discountEndsAt) {
  const safePrice = Number.isFinite(price) && price >= 0 ? price : 0;
  const safeDiscount =
    Number.isFinite(discount) && discount >= 0 && discount <= 100
      ? discount
      : 0;

  let expiresAt = null;
  if (typeof discountEndsAt === "string" && discountEndsAt.trim()) {
    const parsed = Date.parse(discountEndsAt.trim());
    if (Number.isFinite(parsed)) {
      expiresAt = new Date(parsed).toISOString();
    }
  }

  const hasDiscount = safeDiscount > 0;
  const isExpired = Boolean(
    hasDiscount && expiresAt && Date.parse(expiresAt) <= Date.now(),
  );
  const discountActive = hasDiscount && !isExpired;
  const finalPrice = discountActive
    ? Number((safePrice * (1 - safeDiscount / 100)).toFixed(2))
    : Number(safePrice.toFixed(2));

  return {
    discountEndsAt: expiresAt,
    discountActive,
    discountExpired: isExpired,
    finalPrice,
  };
}

function normalizeProduct(raw) {
  if (!raw || typeof raw !== "object") return null;

  const title =
    String(raw.title ?? raw.name ?? "").trim() || "Untitled Product";
  const description = String(raw.description ?? "").trim();
  const category = String(raw.category ?? "").trim();
  const tag = String(raw.tag ?? "").trim();

  const rawPrice = Number(raw.price);
  const price = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;

  const rawDiscount = Number(raw.discount ?? 0);
  const discount =
    Number.isFinite(rawDiscount) && rawDiscount >= 0 && rawDiscount <= 100
      ? rawDiscount
      : 0;

  const discountState = computeDiscountState(
    price,
    discount,
    raw.discountEndsAt,
  );

  const rawImages = Array.isArray(raw.images)
    ? raw.images
    : typeof raw.image === "string" && raw.image.trim()
      ? [raw.image]
      : [];

  const images = rawImages.map(normalizeImageUrl).filter(Boolean);

  return {
    id: String(raw.id ?? crypto.randomUUID()),
    title,
    description,
    category,
    tag,
    price,
    discount,
    discountEndsAt: discountState.discountEndsAt,
    discountActive: discountState.discountActive,
    discountExpired: discountState.discountExpired,
    finalPrice: discountState.finalPrice,
    images,
    createdAt: raw.createdAt || new Date(0).toISOString(),
  };
}

function getProducts() {
  const list = readJSON(productsPath, []);
  if (!Array.isArray(list)) return [];
  return list.map(normalizeProduct).filter(Boolean);
}

function saveProducts(products) {
  writeJSON(productsPath, products);
}

function findProductIndex(products, id) {
  const target = String(id);
  return products.findIndex((p) => String(p.id) === target);
}

function getKeys() {
  const list = readJSON(keysPath, []);
  if (!Array.isArray(list)) return [];
  return list.map((key) => ({
    ...key,
    permissions:
      Array.isArray(key.permissions) && key.permissions.length
        ? key.permissions.filter((perm) => VALID_API_PERMISSIONS.includes(perm))
        : [...VALID_API_PERMISSIONS],
  }));
}

function saveKeys(keys) {
  writeJSON(keysPath, keys);
}

/* Discord User Lookup */

function getDefaultDiscordAvatar(discordId) {
  try {
    const idx = Number((BigInt(discordId) >> 22n) % 6n);
    return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
  } catch {
    return "https://cdn.discordapp.com/embed/avatars/0.png";
  }
}

async function fetchDiscordUserProfile(discordId) {
  const currentConfig = getConfig();
  const botToken = (
    process.env.DISCORD_BOT_TOKEN ||
    currentConfig.discord.botToken ||
    ""
  ).trim();

  if (!botToken) {
    return {
      ok: false,
      reason: "bot_token_missing",
      message:
        "Discord Bot Token is not configured. Add it in Settings to fetch avatar & username automatically, or enter them manually.",
      avatar: getDefaultDiscordAvatar(discordId),
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const response = await fetch(
      `https://discord.com/api/v10/users/${encodeURIComponent(discordId)}`,
      {
        headers: { Authorization: `Bot ${botToken}` },
        signal: controller.signal,
      },
    );

    if (response.status === 404) {
      return {
        ok: false,
        reason: "not_found",
        message: "Discord user not found for this ID.",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        reason: "discord_error",
        message: `Discord API returned HTTP ${response.status}. Verify your Bot Token in Settings.`,
      };
    }

    const user = await response.json();
    let avatar = getDefaultDiscordAvatar(user.id);
    if (user.avatar) {
      const ext = user.avatar.startsWith("a_") ? "gif" : "png";
      avatar = `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.${ext}?size=256`;
    }

    return {
      ok: true,
      id: user.id,
      username: user.username || "",
      displayName: user.global_name || user.username || "",
      avatar,
    };
  } catch (err) {
    return {
      ok: false,
      reason: "network_error",
      message:
        err.name === "AbortError"
          ? "Discord API timed out. Please try again."
          : "Could not reach Discord API.",
    };
  } finally {
    clearTimeout(timer);
  }
}

/* Subscribers */

function computeSubscriberState(sub) {
  const now = Date.now();
  const startMs = Date.parse(sub.startedAt);
  const endMs = Date.parse(sub.expiresAt);
  const totalMs = Math.max(1, endMs - startMs);
  const remainingMs = endMs - now;

  let status = "active";
  if (sub.paused) {
    status = "paused";
  } else if (remainingMs <= 0) {
    status = "expired";
  } else if (remainingMs <= 3 * 24 * 60 * 60 * 1000) {
    status = "expiring_soon";
  }

  const daysRemaining =
    remainingMs > 0 ? Math.floor(remainingMs / (24 * 60 * 60 * 1000)) : 0;
  const hoursRemaining =
    remainingMs > 0
      ? Math.floor((remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000))
      : 0;

  const progressPercent =
    remainingMs <= 0
      ? 0
      : Math.min(100, Math.max(0, Math.round((remainingMs / totalMs) * 100)));

  const totalPrice = Number.isFinite(Number(sub.totalPrice))
    ? Math.max(0, Number(Number(sub.totalPrice).toFixed(2)))
    : 0;
  const paidAmount = Number.isFinite(Number(sub.paidAmount))
    ? Math.max(0, Number(Number(sub.paidAmount).toFixed(2)))
    : 0;
  const debt = Math.max(0, Number((totalPrice - paidAmount).toFixed(2)));

  return {
    status,
    daysRemaining,
    hoursRemaining,
    progressPercent,
    totalPrice,
    paidAmount,
    debt,
  };
}

function normalizeSubscriber(raw) {
  if (!raw || typeof raw !== "object") return null;

  const discordId = String(raw.discordId || "").trim();
  if (!/^\d{17,20}$/.test(discordId)) return null;

  const username = String(raw.username || "").trim();
  const displayName = String(raw.displayName || username || discordId).trim();
  const avatar =
    normalizeImageUrl(raw.avatar) || getDefaultDiscordAvatar(discordId);

  const validServiceIds = new Set(getServiceIds());
  const services = Array.isArray(raw.services)
    ? [...new Set(raw.services.map(String))].filter(
        (s) => validServiceIds.has(s) || SUBSCRIBER_SERVICES.includes(s),
      )
    : [];

  const customServices = Array.isArray(raw.customServices)
    ? raw.customServices.map((s) => String(s).trim()).filter(Boolean)
    : typeof raw.customServices === "string"
      ? raw.customServices
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

  const startedAt =
    typeof raw.startedAt === "string" &&
    Number.isFinite(Date.parse(raw.startedAt))
      ? new Date(raw.startedAt).toISOString()
      : new Date().toISOString();

  const expiresAt =
    typeof raw.expiresAt === "string" &&
    Number.isFinite(Date.parse(raw.expiresAt))
      ? new Date(raw.expiresAt).toISOString()
      : new Date(
          Date.parse(startedAt) + 30 * 24 * 60 * 60 * 1000,
        ).toISOString();

  const currency = CURRENCIES.includes(raw.currency) ? raw.currency : "USD";
  const paused = Boolean(raw.paused);
  const notes = String(raw.notes || "").trim();

  const state = computeSubscriberState({
    startedAt,
    expiresAt,
    paused,
    totalPrice: raw.totalPrice,
    paidAmount: raw.paidAmount,
  });

  return {
    id: String(raw.id || crypto.randomUUID()),
    discordId,
    username,
    displayName,
    avatar,
    services,
    customServices,
    startedAt,
    expiresAt,
    durationKey: String(raw.durationKey || "30"),
    currency,
    totalPrice: state.totalPrice,
    paidAmount: state.paidAmount,
    debt: state.debt,
    paused,
    status: state.status,
    daysRemaining: state.daysRemaining,
    hoursRemaining: state.hoursRemaining,
    progressPercent: state.progressPercent,
    lastExpiryDmFor: raw.lastExpiryDmFor || null,
    notes,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function getSubscribers() {
  const list = readJSON(subscribersPath, []);
  if (!Array.isArray(list)) return [];
  return list.map(normalizeSubscriber).filter(Boolean);
}

function saveSubscribers(subscribers) {
  writeJSON(subscribersPath, subscribers);
}

function parseSubscriberInput(body, existing = null) {
  const discordId = String(body.discordId ?? existing?.discordId ?? "").trim();
  if (!/^\d{17,20}$/.test(discordId)) {
    throw new Error("Invalid Discord User ID. Expected 17-20 digits.");
  }

  const validServiceIds = new Set(getServiceIds());
  const rawServices = Array.isArray(body.services)
    ? body.services
    : body.services
      ? [body.services]
      : [];
  const services = [...new Set(rawServices.map(String))].filter(
    (s) => validServiceIds.has(s) || SUBSCRIBER_SERVICES.includes(s),
  );

  const customServicesRaw = String(body.customServices || "").trim();
  const customServices = customServicesRaw
    ? customServicesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 12)
    : [];

  if (!services.length && !customServices.length) {
    throw new Error(
      "Please select at least one service or enter a custom service.",
    );
  }

  let startedAtDate = new Date();
  if (typeof body.startedAt === "string" && body.startedAt.trim()) {
    const parsedStart = Date.parse(body.startedAt.trim());
    if (!Number.isFinite(parsedStart)) {
      throw new Error("Invalid start date/time.");
    }
    startedAtDate = new Date(parsedStart);
  } else if (existing?.startedAt) {
    startedAtDate = new Date(existing.startedAt);
  }

  // End date is ALWAYS calculated automatically from start date + duration days
  const durationKey = String(
    body.durationKey || existing?.durationKey || "30",
  ).trim();
  const days = Number(durationKey);
  if (!Number.isFinite(days) || days < 1 || days > 3650) {
    throw new Error("Invalid subscription duration.");
  }
  const expiresAtDate = new Date(
    startedAtDate.getTime() + days * 24 * 60 * 60 * 1000,
  );

  const totalPrice = Number(
    body.totalPrice === "" || body.totalPrice == null ? 0 : body.totalPrice,
  );
  const paidAmount = Number(
    body.paidAmount === "" || body.paidAmount == null ? 0 : body.paidAmount,
  );

  if (!Number.isFinite(totalPrice) || totalPrice < 0) {
    throw new Error("Invalid total price.");
  }
  if (!Number.isFinite(paidAmount) || paidAmount < 0) {
    throw new Error("Invalid paid amount.");
  }

  const currency = CURRENCIES.includes(body.currency) ? body.currency : "USD";
  const paused =
    body.paused === "on" || body.paused === "true" || body.paused === true;
  const notes = String(body.notes || "")
    .trim()
    .slice(0, 1500);

  const username = String(body.username ?? existing?.username ?? "")
    .trim()
    .slice(0, 80);
  const displayName = String(
    body.displayName ?? existing?.displayName ?? username ?? discordId,
  )
    .trim()
    .slice(0, 80);

  let avatar = getDefaultDiscordAvatar(discordId);
  if (typeof body.avatar === "string" && body.avatar.trim()) {
    const validAvatar = normalizeImageUrl(body.avatar.trim());
    if (!validAvatar) {
      throw new Error("Invalid avatar URL.");
    }
    avatar = validAvatar;
  } else if (existing?.avatar) {
    avatar = existing.avatar;
  }

  return {
    discordId,
    username,
    displayName,
    avatar,
    services,
    customServices,
    startedAt: startedAtDate.toISOString(),
    expiresAt: expiresAtDate.toISOString(),
    durationKey,
    currency,
    totalPrice: Number(totalPrice.toFixed(2)),
    paidAmount: Number(paidAmount.toFixed(2)),
    paused,
    notes,
  };
}

function getLanguages() {
  try {
    return fs
      .readdirSync(languagesPath)
      .filter((file) => /^[a-z]{2,3}(-[A-Za-z0-9]+)?\.json$/.test(file))
      .map((file) => path.basename(file, ".json"));
  } catch {
    return ["en"];
  }
}

function getLanguage(code) {
  const available = getLanguages();
  const currentConfig = getConfig();
  const fallback = available.includes(currentConfig.defaultLanguage)
    ? currentConfig.defaultLanguage
    : available.includes("en")
      ? "en"
      : available[0] || "en";

  const selected =
    typeof code === "string" && available.includes(code) ? code : fallback;

  const english = readJSON(path.join(languagesPath, "en.json"), {});
  const selectedData = readJSON(
    path.join(languagesPath, `${selected}.json`),
    {},
  );

  return {
    code: selected,
    translations: { ...english, ...selectedData },
  };
}

function isSafeRedirectPath(referrer, req) {
  if (!referrer || typeof referrer !== "string") return "/";

  if (referrer.startsWith("/") && !referrer.startsWith("//")) {
    return referrer;
  }

  try {
    const parsed = new URL(referrer);
    const host = req.get("host");
    if (host && parsed.host === host) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}` || "/";
    }
  } catch {
    return "/";
  }

  return "/";
}

function safeEqualsHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

function cleanupUploadedFiles(filesOrPaths = []) {
  const resolvedUploads = path.resolve(uploadsPath);

  for (const item of filesOrPaths) {
    const target = typeof item === "string" ? item : item?.filename;
    if (!target) continue;

    if (typeof item === "string" && !item.startsWith("/uploads/")) {
      continue;
    }

    const filename = path.basename(target);
    if (!filename || filename === "." || filename === "..") continue;

    const filePath = path.resolve(uploadsPath, filename);
    if (!filePath.startsWith(resolvedUploads + path.sep)) continue;

    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (err) {
      console.error("Failed to remove uploaded file:", filePath, err.message);
    }
  }
}

function removeProductImages(product) {
  cleanupUploadedFiles(product?.images || []);
}

function productData(body, images = []) {
  const title = String(body.title ?? body.name ?? "").trim();
  const description = String(body.description ?? "").trim();
  const category = String(body.category ?? "").trim();
  const tag = String(body.tag ?? "").trim();
  const price = Number(body.price);
  const discount = Number(
    body.discount === "" || body.discount == null ? 0 : body.discount,
  );

  if (!title || title.length > 150) {
    throw new Error(
      "Product title is required and must be under 150 characters.",
    );
  }

  if (description.length > 4000) {
    throw new Error("Product description must be under 4000 characters.");
  }

  if (category.length > 60) {
    throw new Error("Product category must be under 60 characters.");
  }

  if (tag.length > 30) {
    throw new Error("Product tag must be under 30 characters.");
  }

  if (!Number.isFinite(price) || price < 0) {
    throw new Error("Invalid product price.");
  }

  if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
    throw new Error("Discount must be between 0 and 100.");
  }

  let discountEndsAt = null;
  const rawEnds = body.discountEndsAt;
  if (typeof rawEnds === "string" && rawEnds.trim()) {
    const parsed = Date.parse(rawEnds.trim());
    if (!Number.isFinite(parsed)) {
      throw new Error("Invalid discount expiration date/time.");
    }
    discountEndsAt = new Date(parsed).toISOString();
  }

  const roundedPrice = Number(price.toFixed(2));
  const roundedDiscount = Number(discount.toFixed(2));
  const discountState = computeDiscountState(
    roundedPrice,
    roundedDiscount,
    discountEndsAt,
  );

  return {
    title,
    description,
    category,
    tag,
    price: roundedPrice,
    discount: roundedDiscount,
    discountEndsAt: discountState.discountEndsAt,
    discountActive: discountState.discountActive,
    discountExpired: discountState.discountExpired,
    finalPrice: discountState.finalPrice,
    images: sanitizeImageUrls(images),
  };
}

function renderAdmin(
  res,
  {
    status = 200,
    newApiKey = null,
    error = null,
    notice = null,
    activeSection = null,
    adminRecord = null,
  } = {},
) {
  const currentConfig = getConfig();
  const products = getProducts();
  const subscribers = getSubscribers();
  const servicesCatalog = getServices();
  const keys = getKeys();
  const admins = getAdmins(currentConfig);
  const currentAdmin =
    adminRecord || getAdminRecord(res.locals.user?.id, currentConfig);

  const totalProducts = products.length;
  const activeDiscounts = products.filter((p) => p.discountActive).length;
  const avgPrice = totalProducts
    ? products.reduce((sum, p) => sum + p.finalPrice, 0) / totalProducts
    : 0;

  const activeSubscribers = subscribers.filter(
    (s) => s.status === "active" || s.status === "expiring_soon",
  ).length;
  const expiringSubscribers = subscribers.filter(
    (s) => s.status === "expiring_soon",
  );
  const expiredSubscribers = subscribers.filter((s) => s.status === "expired");
  const totalDebt = Number(
    subscribers.reduce((sum, s) => sum + s.debt, 0).toFixed(2),
  );

  const botTokenConfigured = Boolean(
    (
      process.env.DISCORD_BOT_TOKEN ||
      currentConfig.discord.botToken ||
      ""
    ).trim(),
  );

  const resolvedSection = activeSection || firstAllowedSection(currentAdmin);

  return res.status(status).render("admin", {
    title: `${res.locals.t.dashboard} | ${res.locals.t.site_name}`,
    page: "dashboard",
    products,
    subscribers,
    expiringSubscribers,
    expiredSubscribers,
    servicesCatalog,
    serviceLabelMap: getServiceLabelMap(servicesCatalog),
    keys,
    admins,
    currentAdmin,
    adminPermissions: ADMIN_PERMISSIONS,
    adminRolePresets: ADMIN_ROLE_PRESETS,
    validAdminRoles: VALID_ADMIN_ROLES,
    availablePermissions: VALID_API_PERMISSIONS,
    subscriberServices: SUBSCRIBER_SERVICES,
    currencies: CURRENCIES,
    siteUrl: currentConfig.siteUrl,
    callbackUrl: currentConfig.discord.callbackUrl,
    botTokenConfigured,
    dbStats: db.getStats(),
    stats: {
      totalProducts,
      activeDiscounts,
      totalAdmins: admins.length,
      totalKeys: keys.length,
      totalSubscribers: subscribers.length,
      activeSubscribers,
      expiringCount: expiringSubscribers.length,
      expiredCount: expiredSubscribers.length,
      totalDebt,
      avgPrice,
    },
    newApiKey,
    error,
    notice,
    activeSection: resolvedSection,
  });
}

if (process.env.TRUST_PROXY === "true" || config.trustProxy) {
  app.set("trust proxy", 1);
}

app.set("view engine", "ejs");
app.set("views", path.join(ROOT, "views"));

app.use(
  helmet({
    referrerPolicy: { policy: "same-origin" },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "https:", "http:"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
      },
    },
  }),
);

app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(express.json({ limit: "1mb" }));
app.use("/public", express.static(path.join(ROOT, "public")));
app.use("/uploads", express.static(uploadsPath));

const cookieSecure =
  process.env.COOKIE_SECURE === "true" || Boolean(config.cookieSecure);

app.use(
  session({
    secret: effectiveSessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: cookieSecure,
      maxAge: 1000 * 60 * 60 * 8,
    },
  }),
);

app.use(passport.initialize());
app.use(passport.session());

passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((user, done) => done(null, user));

const discordConfigured = Boolean(
  config.discord.clientId &&
  config.discord.clientSecret &&
  config.discord.callbackUrl,
);

if (discordConfigured) {
  passport.use(
    new DiscordStrategy(
      {
        clientID: config.discord.clientId,
        clientSecret: config.discord.clientSecret,
        callbackURL: config.discord.callbackUrl,
        scope: ["identify"],
      },
      (accessToken, refreshToken, profile, done) => {
        done(null, {
          id: profile.id,
          username: profile.username,
          avatar: profile.avatar,
        });
      },
    ),
  );
} else {
  console.warn(
    "[WARN] Discord OAuth is not configured in config/config.json. Admin login is disabled until clientId, clientSecret, and callbackUrl are set.",
  );
}

app.use((req, res, next) => {
  const queryLang = typeof req.query.lang === "string" ? req.query.lang : null;
  const available = getLanguages();

  if (queryLang && available.includes(queryLang) && req.session) {
    req.session.language = queryLang;
  }

  const currentConfig = getConfig();
  const selected =
    queryLang || req.session?.language || currentConfig.defaultLanguage || "en";
  const language = getLanguage(selected);

  res.locals.lang = language.code;
  res.locals.t = language.translations;
  res.locals.languages = available;
  res.locals.user = req.user || null;
  res.locals.siteUrl = currentConfig.siteUrl;
  res.locals.currentPath = req.path;

  next();
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
});

function isAdmin(req, res, next) {
  if (!req.isAuthenticated || !req.isAuthenticated()) {
    return res.redirect("/admin/login");
  }

  const adminRecord = getAdminRecord(req.user.id);
  if (!adminRecord) {
    return res.status(403).render("login", {
      error: res.locals.t.access_denied,
    });
  }

  req.adminRecord = adminRecord;
  res.locals.currentAdmin = adminRecord;
  next();
}

function requireAdminPermission(permission) {
  return (req, res, next) => {
    if (hasAdminPerm(req.adminRecord, permission)) {
      return next();
    }

    if (req.path.startsWith("/admin/discord/lookup")) {
      return res.status(403).json({
        ok: false,
        message: res.locals.t.access_denied,
      });
    }

    return renderAdmin(res, {
      status: 403,
      error: res.locals.t.access_denied,
      adminRecord: req.adminRecord,
    });
  };
}

function requireApiKey(requiredPermission = null) {
  return (req, res, next) => {
    const authorization = req.headers.authorization || "";
    const token = authorization.startsWith("Bearer ")
      ? authorization.slice(7).trim()
      : "";

    if (!token) {
      return res.status(401).json({ error: "API key required" });
    }

    const hash = crypto.createHash("sha256").update(token).digest("hex");
    const matchedKey = getKeys().find((key) => safeEqualsHex(key?.hash, hash));

    if (!matchedKey) {
      return res.status(403).json({ error: "Invalid API key" });
    }

    if (
      requiredPermission &&
      !(matchedKey.permissions || []).includes(requiredPermission)
    ) {
      return res.status(403).json({
        error: `Insufficient permissions. Required scope: ${requiredPermission}`,
      });
    }

    req.apiKey = matchedKey;
    next();
  };
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsPath),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: MAX_IMAGES,
  },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(file.mimetype) || !ALLOWED_IMAGE_EXT.has(ext)) {
      return cb(new Error("Only JPG, PNG and WEBP images are allowed."));
    }
    cb(null, true);
  },
});

/* Public Pages */

app.get("/", (req, res) => {
  const products = getProducts();
  res.render("index", {
    title: `${res.locals.t.site_name} — ${res.locals.t.home}`,
    products,
  });
});

app.get("/products", (req, res) => {
  const products = getProducts();
  res.render("products", {
    title: `${res.locals.t.products} | ${res.locals.t.site_name}`,
    products,
  });
});

app.get("/products/:id", (req, res) => {
  const products = getProducts();
  const index = findProductIndex(products, req.params.id);

  if (index === -1) {
    return res.status(404).render("404", {
      title: `404 | ${res.locals.t.site_name}`,
      heading: res.locals.t.product_not_found,
      message: res.locals.t.page_not_found_desc,
    });
  }

  const product = products[index];
  res.render("product", {
    title: `${product.title} | ${res.locals.t.site_name}`,
    product,
  });
});

app.get("/product/:id", (req, res) => {
  const products = getProducts();
  const index = findProductIndex(products, req.params.id);

  if (index === -1) {
    return res.status(404).render("404", {
      title: `404 | ${res.locals.t.site_name}`,
      heading: res.locals.t.product_not_found,
      message: res.locals.t.page_not_found_desc,
    });
  }

  return res.redirect(
    301,
    `/products/${encodeURIComponent(products[index].id)}`,
  );
});

/* Subscriber Public Profile Page */

function renderSubscriberProfile(req, res) {
  const discordId = String(req.params.discordId || "").trim();
  const subscriber = getSubscribers().find((s) => s.discordId === discordId);

  if (!subscriber) {
    return res.status(404).render("404", {
      title: `404 | ${res.locals.t.site_name}`,
      heading: res.locals.t.subscriber_not_found,
      message: res.locals.t.page_not_found_desc,
    });
  }

  return res.render("subscriber", {
    title: `${subscriber.displayName} | ${res.locals.t.site_name}`,
    subscriber,
    serviceLabelMap: getServiceLabelMap(),
  });
}

app.get("/subscriber/:discordId", renderSubscriberProfile);
app.get("/u/:discordId", renderSubscriberProfile);

app.get("/favicon.ico", (req, res) => {
  res.sendFile(path.join(ROOT, "public/images/Three Knights.png"));
});

app.get("/api-docs", (req, res) => {
  res.sendFile(path.join(ROOT, "public/api-docs.html"));
});

app.get("/language/:code", (req, res) => {
  const code = req.params.code;

  if (!getLanguages().includes(code)) {
    return res.status(404).render("404", {
      title: `404 | ${res.locals.t.site_name}`,
      heading: "Language not found",
      message: res.locals.t.page_not_found_desc,
    });
  }

  if (req.session) {
    req.session.language = code;
  }

  const requestedRedirect =
    typeof req.query.redirect === "string" ? req.query.redirect : null;
  const fallbackTarget = requestedRedirect || req.get("Referrer") || "/";
  res.redirect(isSafeRedirectPath(fallbackTarget, req));
});

/* Auth Routes */

const OAUTH_ERRORS = {
  oauth_expired:
    "Discord login link expired or was already used. Please click Login with Discord again.",
  oauth_cancelled: "Discord login was cancelled.",
  oauth_failed: "Discord authentication failed. Please try again.",
};

app.get("/admin/login", (req, res) => {
  const errKey = typeof req.query.error === "string" ? req.query.error : "";
  const error = !discordConfigured
    ? "Discord OAuth is not configured in config/config.json."
    : OAUTH_ERRORS[errKey] || null;
  const notice =
    req.query.logged_out === "1"
      ? "You have been signed out successfully."
      : null;

  res.render("login", { error, notice });
});

app.get("/auth/discord", loginLimiter, (req, res, next) => {
  if (!discordConfigured) {
    return res.status(503).render("login", {
      error: "Discord OAuth is not configured in config/config.json.",
    });
  }
  return passport.authenticate("discord")(req, res, next);
});

app.get("/auth/discord/callback", loginLimiter, (req, res, next) => {
  if (!discordConfigured) {
    return res.redirect("/admin/login");
  }

  if (req.isAuthenticated && req.isAuthenticated()) {
    if (getAdminRecord(req.user?.id)) {
      return res.redirect("/admin");
    }
  }

  if (req.query.error === "access_denied") {
    return res.redirect("/admin/login?error=oauth_cancelled");
  }

  if (typeof req.query.code !== "string" || !req.query.code.trim()) {
    return res.redirect("/admin/login?error=oauth_failed");
  }

  passport.authenticate("discord", (err, user) => {
    if (err) {
      const isInvalidGrant =
        err.code === "invalid_grant" ||
        (err.name === "TokenError" &&
          /invalid\s+"?code"?/i.test(err.message || ""));

      if (isInvalidGrant) {
        console.warn(
          "[AUTH] Discord OAuth code expired or already used (invalid_grant). Verify callbackUrl in config/config.json matches Discord Developer Portal and avoid refreshing the callback URL.",
        );
        return res.redirect("/admin/login?error=oauth_expired");
      }

      console.error("Discord OAuth callback error:", err.message || err);
      return res.redirect("/admin/login?error=oauth_failed");
    }

    if (!user) {
      return res.redirect("/admin/login?error=oauth_failed");
    }

    req.logIn(user, (loginErr) => {
      if (loginErr) {
        console.error("Session login error:", loginErr.message || loginErr);
        return res.redirect("/admin/login?error=oauth_failed");
      }

      if (!getAdminRecord(user.id)) {
        return req.logout(() => {
          res.status(403).render("login", {
            error: res.locals.t.access_denied,
          });
        });
      }

      return res.redirect("/admin");
    });
  })(req, res, next);
});

app.post("/auth/logout", (req, res, next) => {
  req.logout((err) => {
    if (err) return next(err);

    if (!req.session) {
      return res.redirect("/admin/login?logged_out=1");
    }

    req.session.destroy(() => {
      res.clearCookie("connect.sid");
      res.redirect("/admin/login?logged_out=1");
    });
  });
});

/* Admin Routes */

app.get("/admin", isAdmin, (req, res) => {
  const rawNotice =
    typeof req.query.notice === "string" ? req.query.notice : "";
  const notice = NOTICE_KEYS.has(rawNotice) ? res.locals.t[rawNotice] : null;
  renderAdmin(res, { notice, adminRecord: req.adminRecord });
});

/* Admin: Discord User Lookup */

app.get(
  "/admin/discord/lookup/:id",
  isAdmin,
  requireAdminPermission("subscribers"),
  async (req, res) => {
    const id = String(req.params.id || "").trim();
    if (!/^\d{17,20}$/.test(id)) {
      return res.status(400).json({
        ok: false,
        message: "Invalid Discord User ID. Expected 17-20 digits.",
      });
    }

    const result = await fetchDiscordUserProfile(id);
    return res.status(result.ok ? 200 : 200).json(result);
  },
);

/* Admin: Products */

app.post(
  "/admin/products",
  isAdmin,
  requireAdminPermission("products"),
  upload.array("images", MAX_IMAGES),
  (req, res) => {
    const images = (req.files || []).map((file) => `/uploads/${file.filename}`);

    try {
      const product = {
        id: crypto.randomUUID(),
        ...productData(req.body, images),
        createdAt: new Date().toISOString(),
      };

      const products = getProducts();
      products.unshift(product);
      saveProducts(products);

      return res.redirect("/admin?notice=notice_product_added#products");
    } catch (error) {
      cleanupUploadedFiles(req.files || []);
      return renderAdmin(res, {
        status: 400,
        error: error.message,
        activeSection: "products",
        adminRecord: req.adminRecord,
      });
    }
  },
);

app.post(
  "/admin/products/:id/update",
  isAdmin,
  requireAdminPermission("products"),
  upload.array("images", MAX_IMAGES),
  (req, res) => {
    const products = getProducts();
    const index = findProductIndex(products, req.params.id);

    if (index === -1) {
      cleanupUploadedFiles(req.files || []);
      return renderAdmin(res, {
        status: 404,
        error: res.locals.t.product_not_found,
        activeSection: "products",
        adminRecord: req.adminRecord,
      });
    }

    const oldProduct = products[index];
    const uploadedImages = (req.files || []).map(
      (file) => `/uploads/${file.filename}`,
    );

    const removeList = Array.isArray(req.body.removeImages)
      ? req.body.removeImages
      : req.body.removeImages
        ? [req.body.removeImages]
        : [];
    const removeSet = new Set(removeList.map(String));

    try {
      const keptImages = (oldProduct.images || []).filter(
        (img) => !removeSet.has(img),
      );
      const mergedImages = [...keptImages, ...uploadedImages];

      if (mergedImages.length > MAX_IMAGES) {
        throw new Error(`A product can have at most ${MAX_IMAGES} images.`);
      }

      products[index] = {
        ...oldProduct,
        ...productData(req.body, mergedImages),
      };

      saveProducts(products);

      const removedImages = (oldProduct.images || []).filter((img) =>
        removeSet.has(img),
      );
      cleanupUploadedFiles(removedImages);

      return res.redirect("/admin?notice=notice_product_updated#products");
    } catch (error) {
      cleanupUploadedFiles(req.files || []);
      return renderAdmin(res, {
        status: 400,
        error: error.message,
        activeSection: "products",
        adminRecord: req.adminRecord,
      });
    }
  },
);

app.post(
  "/admin/products/:id/delete",
  isAdmin,
  requireAdminPermission("products"),
  (req, res) => {
    const products = getProducts();
    const index = findProductIndex(products, req.params.id);

    if (index === -1) {
      return renderAdmin(res, {
        status: 404,
        error: res.locals.t.product_not_found,
        activeSection: "products",
        adminRecord: req.adminRecord,
      });
    }

    const [removed] = products.splice(index, 1);
    removeProductImages(removed);
    saveProducts(products);

    res.redirect("/admin?notice=notice_product_deleted#products");
  },
);

/* Admin: Subscribers */

app.post(
  "/admin/subscribers",
  isAdmin,
  requireAdminPermission("subscribers"),
  async (req, res) => {
    try {
      const data = parseSubscriberInput(req.body);

      // Always fetch live profile from Discord automatically if bot token is configured
      const looked = await fetchDiscordUserProfile(data.discordId);
      if (looked.ok) {
        data.username = looked.username;
        data.displayName =
          looked.displayName || looked.username || data.discordId;
        data.avatar = looked.avatar;
      }

      const subscribers = getSubscribers();
      const existingIdx = subscribers.findIndex(
        (s) => s.discordId === data.discordId,
      );
      const nowIso = new Date().toISOString();
      let savedSub;

      if (existingIdx !== -1) {
        savedSub = normalizeSubscriber({
          ...subscribers[existingIdx],
          ...data,
          lastExpiryDmFor: null,
          updatedAt: nowIso,
        });
        subscribers[existingIdx] = savedSub;
      } else {
        savedSub = normalizeSubscriber({
          id: crypto.randomUUID(),
          ...data,
          lastExpiryDmFor: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        subscribers.unshift(savedSub);
      }

      saveSubscribers(subscribers);

      let noticeKey = "notice_subscriber_added";
      if (req.body.sendDm === "on" && savedSub) {
        const dmResult = await sendDiscordDM(
          savedSub.discordId,
          buildSubscriptionEmbed(savedSub, "new"),
        );
        if (!dmResult.ok) {
          noticeKey = "notice_dm_failed";
        }
      }

      return res.redirect(`/admin?notice=${noticeKey}#subscriptions`);
    } catch (error) {
      return renderAdmin(res, {
        status: 400,
        error: error.message,
        activeSection: "add-subscriber",
        adminRecord: req.adminRecord,
      });
    }
  },
);

app.post(
  "/admin/subscribers/:id/renew",
  isAdmin,
  requireAdminPermission("subscribers"),
  async (req, res) => {
    const subscribers = getSubscribers();
    const index = subscribers.findIndex(
      (s) => String(s.id) === String(req.params.id),
    );

    if (index === -1) {
      return renderAdmin(res, {
        status: 404,
        error: res.locals.t.subscriber_not_found,
        activeSection: "subscriptions",
        adminRecord: req.adminRecord,
      });
    }

    try {
      const sub = subscribers[index];
      const days = Number(req.body.durationKey || 30);
      if (!Number.isFinite(days) || days < 1 || days > 3650) {
        throw new Error("Invalid renewal duration.");
      }

      const nowMs = Date.now();
      const currentEndMs = Date.parse(sub.expiresAt);
      const baseMs = currentEndMs > nowMs ? currentEndMs : nowMs;
      const newExpiresAt = new Date(
        baseMs + days * 24 * 60 * 60 * 1000,
      ).toISOString();

      const addPrice = Number(req.body.addPrice || 0);
      const addPaid = Number(req.body.addPaid || 0);
      const totalPrice =
        Number.isFinite(addPrice) && addPrice > 0
          ? sub.totalPrice + addPrice
          : sub.totalPrice;
      const paidAmount =
        Number.isFinite(addPaid) && addPaid > 0
          ? sub.paidAmount + addPaid
          : sub.paidAmount;

      const updated = normalizeSubscriber({
        ...sub,
        expiresAt: newExpiresAt,
        durationKey: String(days),
        totalPrice,
        paidAmount,
        paused: false,
        lastExpiryDmFor: null,
        updatedAt: new Date().toISOString(),
      });

      subscribers[index] = updated;
      saveSubscribers(subscribers);

      let noticeKey = "notice_subscriber_renewed";
      if (req.body.sendDm === "on") {
        const dmResult = await sendDiscordDM(
          updated.discordId,
          buildSubscriptionEmbed(updated, "renewed"),
        );
        if (!dmResult.ok) {
          noticeKey = "notice_dm_failed";
        }
      }

      return res.redirect(`/admin?notice=${noticeKey}#subscriptions`);
    } catch (error) {
      return renderAdmin(res, {
        status: 400,
        error: error.message,
        activeSection: "subscriptions",
        adminRecord: req.adminRecord,
      });
    }
  },
);

app.post(
  "/admin/subscribers/:id/remind",
  isAdmin,
  requireAdminPermission("subscribers"),
  async (req, res) => {
    const sub = getSubscribers().find(
      (s) => String(s.id) === String(req.params.id),
    );
    if (!sub) {
      return renderAdmin(res, {
        status: 404,
        error: res.locals.t.subscriber_not_found,
        activeSection: "subscriptions",
        adminRecord: req.adminRecord,
      });
    }

    const dmType =
      sub.status === "expired"
        ? "expired"
        : sub.status === "expiring_soon"
          ? "expiring_soon"
          : "new";
    const result = await sendDiscordDM(
      sub.discordId,
      buildSubscriptionEmbed(sub, dmType),
    );
    return res.redirect(
      `/admin?notice=${result.ok ? "notice_reminder_sent" : "notice_dm_failed"}#subscriptions`,
    );
  },
);

/* Admin: Services Catalog & Pricing */

app.post(
  "/admin/services",
  isAdmin,
  requireAdminPermission("settings"),
  (req, res) => {
    const name = String(req.body.name || "")
      .trim()
      .slice(0, 80);
    const rawId = String(req.body.id || name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "");
    const id = rawId || `svc_${crypto.randomBytes(3).toString("hex")}`;
    const price = Number(req.body.price);
    const currency = CURRENCIES.includes(req.body.currency)
      ? req.body.currency
      : "USD";
    const enabled = req.body.enabled !== "off";

    if (!name) {
      return renderAdmin(res, {
        status: 400,
        error: "Service name is required.",
        activeSection: "settings",
        adminRecord: req.adminRecord,
      });
    }

    if (!Number.isFinite(price) || price < 0) {
      return renderAdmin(res, {
        status: 400,
        error: "Invalid service price.",
        activeSection: "settings",
        adminRecord: req.adminRecord,
      });
    }

    const services = getServices();
    const existingIdx = services.findIndex((s) => s.id === id);
    const nextItem = {
      id,
      name,
      price: Number(price.toFixed(2)),
      currency,
      enabled,
    };

    if (existingIdx !== -1) services[existingIdx] = nextItem;
    else services.push(nextItem);

    saveServices(services);
    return res.redirect("/admin?notice=notice_service_saved#settings");
  },
);

app.post(
  "/admin/services/:id/delete",
  isAdmin,
  requireAdminPermission("settings"),
  (req, res) => {
    const targetId = String(req.params.id);
    saveServices(getServices().filter((s) => s.id !== targetId));
    return res.redirect("/admin?notice=notice_service_deleted#settings");
  },
);

app.post(
  "/admin/subscribers/:id/update",
  isAdmin,
  requireAdminPermission("subscribers"),
  async (req, res) => {
    const subscribers = getSubscribers();
    const index = subscribers.findIndex(
      (s) => String(s.id) === String(req.params.id),
    );

    if (index === -1) {
      return renderAdmin(res, {
        status: 404,
        error: res.locals.t.subscriber_not_found,
        activeSection: "subscribers",
        adminRecord: req.adminRecord,
      });
    }

    try {
      const oldSub = subscribers[index];
      const data = parseSubscriberInput(req.body, oldSub);

      // Auto-refresh from Discord if Discord ID changed or explicitly requested
      if (
        data.discordId !== oldSub.discordId ||
        req.body.refreshDiscord === "on" ||
        !data.username
      ) {
        const looked = await fetchDiscordUserProfile(data.discordId);
        if (looked.ok) {
          data.username = looked.username;
          data.displayName =
            looked.displayName || looked.username || data.discordId;
          data.avatar = looked.avatar;
        }
      }

      subscribers[index] = {
        ...oldSub,
        ...data,
        updatedAt: new Date().toISOString(),
      };

      saveSubscribers(subscribers);
      return res.redirect(
        "/admin?notice=notice_subscriber_updated#subscriptions",
      );
    } catch (error) {
      return renderAdmin(res, {
        status: 400,
        error: error.message,
        activeSection: "subscriptions",
        adminRecord: req.adminRecord,
      });
    }
  },
);

app.post(
  "/admin/subscribers/:id/delete",
  isAdmin,
  requireAdminPermission("subscribers"),
  (req, res) => {
    const targetId = String(req.params.id);
    saveSubscribers(getSubscribers().filter((s) => String(s.id) !== targetId));
    res.redirect("/admin?notice=notice_subscriber_deleted#subscriptions");
  },
);

/* Admin: Users & Role Permissions */

app.post(
  "/admin/admins/add",
  isAdmin,
  requireAdminPermission("admins"),
  (req, res) => {
    const id = String(req.body.discordId || "").trim();

    if (!/^\d{17,20}$/.test(id)) {
      return renderAdmin(res, {
        status: 400,
        error: "Invalid Discord User ID. Expected 17-20 digits.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    let role = VALID_ADMIN_ROLES.includes(req.body.role)
      ? req.body.role
      : "support";

    // Only owners can assign owner role
    if (role === "owner" && req.adminRecord.role !== "owner") {
      role = "manager";
    }

    const permissions = normalizeAdminPermissions(role, req.body.permissions);
    const admins = getAdmins();
    const existingIdx = admins.findIndex((a) => a.id === id);

    if (existingIdx !== -1) {
      if (
        admins[existingIdx].role === "owner" &&
        req.adminRecord.role !== "owner"
      ) {
        return renderAdmin(res, {
          status: 403,
          error: "Only an owner can modify another owner account.",
          activeSection: "admins",
          adminRecord: req.adminRecord,
        });
      }
      admins[existingIdx] = { id, role, permissions };
    } else {
      admins.push({ id, role, permissions });
    }

    saveAdmins(admins);
    res.redirect("/admin?notice=notice_admin_added#admins");
  },
);

app.post(
  "/admin/admins/:id/update",
  isAdmin,
  requireAdminPermission("admins"),
  (req, res) => {
    const targetId = String(req.params.id);
    const admins = getAdmins();
    const index = admins.findIndex((a) => a.id === targetId);

    if (index === -1) {
      return renderAdmin(res, {
        status: 404,
        error: "Admin user not found.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    if (admins[index].role === "owner" && req.adminRecord.role !== "owner") {
      return renderAdmin(res, {
        status: 403,
        error: "Only an owner can modify an owner account.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    let role = VALID_ADMIN_ROLES.includes(req.body.role)
      ? req.body.role
      : admins[index].role;

    if (role === "owner" && req.adminRecord.role !== "owner") {
      role = "manager";
    }

    // Prevent demoting the last owner
    const ownerCount = admins.filter((a) => a.role === "owner").length;
    if (admins[index].role === "owner" && role !== "owner" && ownerCount <= 1) {
      return renderAdmin(res, {
        status: 400,
        error: "Cannot demote the last owner account.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    admins[index] = {
      id: targetId,
      role,
      permissions: normalizeAdminPermissions(role, req.body.permissions),
    };

    saveAdmins(admins);
    res.redirect("/admin?notice=notice_admin_updated#admins");
  },
);

app.post(
  "/admin/admins/:id/delete",
  isAdmin,
  requireAdminPermission("admins"),
  (req, res) => {
    const targetId = String(req.params.id);

    if (targetId === String(req.user.id)) {
      return renderAdmin(res, {
        status: 400,
        error: "You cannot remove your own admin access.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    const admins = getAdmins();
    const target = admins.find((a) => a.id === targetId);
    if (target?.role === "owner" && req.adminRecord.role !== "owner") {
      return renderAdmin(res, {
        status: 403,
        error: "Only an owner can remove another owner account.",
        activeSection: "admins",
        adminRecord: req.adminRecord,
      });
    }

    saveAdmins(admins.filter((a) => a.id !== targetId));
    res.redirect("/admin?notice=notice_admin_deleted#admins");
  },
);

/* Admin: API Keys */

app.post(
  "/admin/api-keys",
  isAdmin,
  requireAdminPermission("api_keys"),
  (req, res) => {
    const name = String(req.body.name || "").trim();

    if (!name || name.length > 60) {
      return renderAdmin(res, {
        status: 400,
        error: "API key name is required and must be under 60 characters.",
        activeSection: "api-keys",
        adminRecord: req.adminRecord,
      });
    }

    const rawPerms = Array.isArray(req.body.permissions)
      ? req.body.permissions
      : req.body.permissions
        ? [req.body.permissions]
        : [];
    const permissions = [...new Set(rawPerms.map(String))].filter((perm) =>
      VALID_API_PERMISSIONS.includes(perm),
    );

    if (!permissions.length) {
      return renderAdmin(res, {
        status: 400,
        error: res.locals.t.perm_required || "Select at least one permission.",
        activeSection: "api-keys",
        adminRecord: req.adminRecord,
      });
    }

    const token = `tk_${crypto.randomBytes(32).toString("hex")}`;
    const hash = crypto.createHash("sha256").update(token).digest("hex");

    const keys = getKeys();
    keys.push({
      id: crypto.randomUUID(),
      name,
      hash,
      permissions,
      createdAt: new Date().toISOString(),
    });

    saveKeys(keys);

    return renderAdmin(res, {
      newApiKey: token,
      notice: res.locals.t.notice_key_created,
      activeSection: "api-keys",
      adminRecord: req.adminRecord,
    });
  },
);

app.post(
  "/admin/api-keys/:id/delete",
  isAdmin,
  requireAdminPermission("api_keys"),
  (req, res) => {
    const targetId = String(req.params.id);
    saveKeys(getKeys().filter((key) => String(key.id) !== targetId));
    res.redirect("/admin?notice=notice_key_revoked#api-keys");
  },
);

/* Admin: Settings (Domain & Discord Bot Token) */

app.post(
  "/admin/settings",
  isAdmin,
  requireAdminPermission("settings"),
  (req, res) => {
    const rawSiteUrl = String(req.body.siteUrl || "").trim();
    let siteUrl;

    try {
      const parsed = new URL(rawSiteUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("Site URL must start with http:// or https://");
      }
      siteUrl = parsed.origin;
    } catch {
      return renderAdmin(res, {
        status: 400,
        error:
          "Please enter a valid domain URL (e.g. https://threeknights.com).",
        activeSection: "settings",
        adminRecord: req.adminRecord,
      });
    }

    const currentConfig = getConfig();
    currentConfig.siteUrl = siteUrl;
    currentConfig.discord = currentConfig.discord || {};

    if (req.body.clearBotToken === "on") {
      currentConfig.discord.botToken = "";
    } else if (
      typeof req.body.botToken === "string" &&
      req.body.botToken.trim()
    ) {
      currentConfig.discord.botToken = req.body.botToken.trim();
    }

    saveConfig(currentConfig);
    return res.redirect("/admin?notice=notice_settings_saved#settings");
  },
);

/* Admin: Database Export / Backup / Import */

const backupUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (ext !== ".json" && file.mimetype !== "application/json") {
      return cb(new Error("Only JSON backup files are allowed."));
    }
    cb(null, true);
  },
});

app.get(
  "/admin/database/export",
  isAdmin,
  requireAdminPermission("settings"),
  (req, res) => {
    const currentConfig = getConfig();
    const snapshot = db.exportSnapshot({
      siteUrl: currentConfig.siteUrl,
      defaultLanguage: currentConfig.defaultLanguage,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="three-knights-backup-${stamp}.json"`,
    );
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.send(JSON.stringify(snapshot, null, 2));
  },
);

app.post(
  "/admin/database/backup",
  isAdmin,
  requireAdminPermission("settings"),
  (req, res) => {
    db.createLocalBackup("manual");
    return res.redirect("/admin?notice=notice_db_backup#settings");
  },
);

app.post(
  "/admin/database/import",
  isAdmin,
  requireAdminPermission("settings"),
  backupUpload.single("backupFile"),
  (req, res) => {
    if (!req.file) {
      return renderAdmin(res, {
        status: 400,
        error: "Please select a JSON backup file to import.",
        activeSection: "settings",
        adminRecord: req.adminRecord,
      });
    }

    try {
      const payload = JSON.parse(req.file.buffer.toString("utf8"));
      db.importSnapshot(payload);
      return res.redirect("/admin?notice=notice_db_imported#settings");
    } catch (error) {
      return renderAdmin(res, {
        status: 400,
        error: error.message || "Invalid backup JSON file.",
        activeSection: "settings",
        adminRecord: req.adminRecord,
      });
    }
  },
);

/* Public API */

app.get("/api/v1/meta", (req, res) => {
  const currentConfig = getConfig();
  res.json({
    siteName: "Three Knights",
    siteUrl: currentConfig.siteUrl,
    baseUrl: `${currentConfig.siteUrl}/api/v1`,
    apiDocsUrl: `${currentConfig.siteUrl}/api-docs`,
  });
});

app.get("/api/v1/products", (req, res) => {
  res.json(getProducts());
});

app.get("/api/v1/products/:id", (req, res) => {
  const products = getProducts();
  const index = findProductIndex(products, req.params.id);

  if (index === -1) {
    return res.status(404).json({ error: "Product not found" });
  }

  res.json(products[index]);
});

/* Protected API */

app.post("/api/v1/products", requireApiKey("products:create"), (req, res) => {
  try {
    const incomingImages =
      req.body.images !== undefined
        ? req.body.images
        : typeof req.body.image === "string" && req.body.image.trim()
          ? [req.body.image]
          : [];

    const product = {
      id: crypto.randomUUID(),
      ...productData(req.body, incomingImages),
      createdAt: new Date().toISOString(),
    };

    const products = getProducts();
    products.unshift(product);
    saveProducts(products);

    res.status(201).json(product);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.put(
  "/api/v1/products/:id",
  requireApiKey("products:update"),
  (req, res) => {
    const products = getProducts();
    const index = findProductIndex(products, req.params.id);

    if (index === -1) {
      return res.status(404).json({ error: "Product not found" });
    }

    try {
      const old = products[index];

      const incomingImages =
        req.body.images !== undefined
          ? req.body.images
          : typeof req.body.image === "string" && req.body.image.trim()
            ? [req.body.image]
            : old.images;

      const merged = {
        title: req.body.title ?? req.body.name ?? old.title,
        description: req.body.description ?? old.description,
        category: req.body.category ?? old.category,
        tag: req.body.tag ?? old.tag,
        price: req.body.price ?? old.price,
        discount: req.body.discount ?? old.discount,
        discountEndsAt:
          req.body.discountEndsAt !== undefined
            ? req.body.discountEndsAt
            : old.discountEndsAt,
      };

      products[index] = {
        ...old,
        ...productData(merged, incomingImages),
      };

      saveProducts(products);
      res.json(products[index]);
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  },
);

app.delete(
  "/api/v1/products/:id",
  requireApiKey("products:delete"),
  (req, res) => {
    const products = getProducts();
    const index = findProductIndex(products, req.params.id);

    if (index === -1) {
      return res.status(404).json({ error: "Product not found" });
    }

    const [removed] = products.splice(index, 1);
    removeProductImages(removed);
    saveProducts(products);

    res.json({ success: true });
  },
);

/* Error handling */

app.use((err, req, res, next) => {
  const isApi = req.path.startsWith("/api/");

  if (err instanceof multer.MulterError) {
    const message = `Upload error: ${err.message}`;
    if (isApi) return res.status(400).json({ error: message });
    if (req.path.startsWith("/admin") && req.adminRecord) {
      return renderAdmin(res, {
        status: 400,
        error: message,
        adminRecord: req.adminRecord,
      });
    }
    return res.status(400).send(message);
  }

  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON payload." });
  }

  if (err) {
    const isClientError =
      err.status === 400 ||
      err.message === "Only JPG, PNG and WEBP images are allowed.";
    const status = isClientError ? 400 : err.status || 500;

    if (!isClientError) {
      console.error(err);
    }

    const message = err.message || "Request failed.";
    if (isApi) return res.status(status).json({ error: message });
    if (
      req.path.startsWith("/admin") &&
      req.isAuthenticated?.() &&
      req.adminRecord
    ) {
      return renderAdmin(res, {
        status,
        error: message,
        adminRecord: req.adminRecord,
      });
    }
    return res.status(status).send(message);
  }

  next();
});

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "Endpoint not found" });
  }

  res.status(404).render("404", {
    title: `404 | ${res.locals.t?.site_name || "Three Knights"}`,
    heading: res.locals.t?.page_not_found || "Page Not Found",
    message:
      res.locals.t?.page_not_found_desc ||
      "The page you are looking for does not exist.",
  });
});

const port = Number(process.env.PORT) || Number(config.port) || 3000;
app.listen(port, () => {
  console.log(`Three Knights running at http://localhost:${port}`);
  // Check for expiring/expired subscriptions every 6 hours and send Discord DM reminders once per cycle
  setInterval(checkExpiringSubscriptionsAndNotify, 6 * 60 * 60 * 1000).unref();
});
