/* ==========================================================================
   NAËL HUB — Logique complète (Appareil, Rappels, Offline & Google Drive v3)
   ========================================================================== */

const GOOGLE_CLIENT_ID = "390991228161-j53qk0ak7vjf9amshn07gf0atk7ral2j.apps.googleusercontent.com";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE_FILENAME = "nael_hub_data.json";

const STORAGE_KEYS = {
  DATA: "nael_hub_data_v1",
  DEVICE_OVERRIDE: "nael_hub_device_override",
  DRIVE_FILE_ID: "nael_hub_drive_file_id",
  LAST_SYNC: "nael_hub_last_sync",
  TOKEN_CACHE: "nael_hub_gis_token_session"
};

const PRIORITY_WEIGHT = { high: 3, medium: 2, low: 1 };
const PRIORITY_LABEL = { high: "Haute", medium: "Moyenne", low: "Basse" };

/* --------------------------------------------------------------------------
   État de l'application
   -------------------------------------------------------------------------- */
const state = {
  activeApp: "reminders",
  filter: "all",       // "all" | "active" | "completed"
  sortBy: "priority",  // "priority" | "dueDate" | "updatedAt"
  searchQuery: "",
  data: loadLocalData(),
  sync: {
    status: "offline", // "offline" | "synced" | "syncing" | "expired"
    accessToken: null,
    tokenExpiresAt: 0,
    tokenClient: null,
    driveFileId: localStorage.getItem(STORAGE_KEYS.DRIVE_FILE_ID) || null,
    lastSyncAt: Number(localStorage.getItem(STORAGE_KEYS.LAST_SYNC)) || null,
    isSyncing: false,
    autoSyncTimer: null
  }
};

/* --------------------------------------------------------------------------
   Références DOM
   -------------------------------------------------------------------------- */
const dom = {
  intro: document.getElementById("p3r-intro"),
  deviceGreeting: document.getElementById("device-greeting"),
  btnEditDevice: document.getElementById("btn-edit-device"),
  syncBadge: document.getElementById("sync-badge"),
  syncStatusText: document.getElementById("sync-status-text"),
  syncLastTime: document.getElementById("sync-last-time"),
  btnDriveSync: document.getElementById("btn-drive-sync"),
  btnDriveSyncLabel: document.getElementById("btn-drive-sync-label"),

  hubNavBtns: document.querySelectorAll(".hub-nav-btn"),
  appViews: document.querySelectorAll(".app-view"),

  statTotal: document.getElementById("stat-total"),
  statActive: document.getElementById("stat-active"),
  statDone: document.getElementById("stat-done"),
  statHigh: document.getElementById("stat-high"),

  filterTabs: document.querySelectorAll(".filter-tab"),
  searchInput: document.getElementById("search-input"),
  sortSelect: document.getElementById("sort-select"),
  remindersList: document.getElementById("reminders-list"),
  emptyState: document.getElementById("empty-state"),

  btnNewReminder: document.getElementById("btn-new-reminder"),
  btnFabNew: document.getElementById("btn-fab-new"),

  reminderModal: document.getElementById("reminder-modal"),
  modalTitle: document.getElementById("modal-title"),
  reminderForm: document.getElementById("reminder-form"),
  fieldId: document.getElementById("field-id"),
  fieldTitle: document.getElementById("field-title"),
  fieldTag: document.getElementById("field-tag"),
  fieldPriority: document.getElementById("field-priority"),
  fieldDue: document.getElementById("field-due"),
  fieldNote: document.getElementById("field-note"),
  btnCloseModal: document.getElementById("btn-close-modal"),
  btnCancelModal: document.getElementById("btn-cancel-modal"),

  deviceModal: document.getElementById("device-modal"),
  deviceForm: document.getElementById("device-form"),
  fieldDeviceName: document.getElementById("field-device-name"),
  deviceDetectedHint: document.getElementById("device-detected-hint"),
  btnResetDevice: document.getElementById("btn-reset-device"),
  btnCloseDeviceModal: document.getElementById("btn-close-device-modal"),

  toastContainer: document.getElementById("toast-container")
};

/* --------------------------------------------------------------------------
   Utilitaires généraux
   -------------------------------------------------------------------------- */
function generateId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `rem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = `p3r-toast${isError ? " is-error" : ""}`;
  toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
  dom.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transition = "opacity 0.2s ease";
    window.setTimeout(() => toast.remove(), 220);
  }, 3000);
}

function formatShortDate(isoDate) {
  if (!isoDate) return "";
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short", year: "numeric" });
}

function isOverdue(isoDate, completed) {
  if (!isoDate || completed) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = isoDate.split("-").map(Number);
  const due = new Date(y, m - 1, d);
  return due < today;
}

function formatSyncTime(ts) {
  if (!ts) return "Stockage local";
  const d = new Date(ts);
  return `Dernière sync ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`;
}

/* --------------------------------------------------------------------------
   1. Détection de l'appareil + Surcharge manuelle
   -------------------------------------------------------------------------- */
function detectDefaultDeviceGreeting() {
  const ua = navigator.userAgent || "";
  const uaDataPlatform = navigator.userAgentData?.platform || "";
  const platform = uaDataPlatform || navigator.platform || "";

  // iOS / iPhone (inclut iPadOS qui s'annonce parfois MacIntel + tactile)
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/MacIntel/i.test(platform) && navigator.maxTouchPoints > 1);
  if (isIOS) {
    return "Bienvenue iPhone de Naël";
  }

  // Windows
  if (/Win/i.test(platform) || /Windows/i.test(ua)) {
    return "Bienvenue l'ordinateur de Naël";
  }

  // Linux (hors Android pour éviter les faux positifs)
  const isAndroid = /Android/i.test(ua);
  if (!isAndroid && (/Linux/i.test(platform) || /Linux|X11/i.test(ua))) {
    return "Bienvenue Linux de Naël";
  }

  return "Bienvenue sur ton espace, Naël";
}

function renderDeviceGreeting() {
  const override = localStorage.getItem(STORAGE_KEYS.DEVICE_OVERRIDE);
  const greeting = override && override.trim() ? override.trim() : detectDefaultDeviceGreeting();
  dom.deviceGreeting.textContent = greeting;
}

function openDeviceModal() {
  const detected = detectDefaultDeviceGreeting();
  const currentOverride = localStorage.getItem(STORAGE_KEYS.DEVICE_OVERRIDE) || "";
  dom.deviceDetectedHint.textContent = `Détection automatique : « ${detected} »`;
  dom.fieldDeviceName.value = currentOverride;
  dom.deviceModal.hidden = false;
  dom.fieldDeviceName.focus();
}

function closeDeviceModal() {
  dom.deviceModal.hidden = true;
}

/* --------------------------------------------------------------------------
   2. Persistance locale & Fusion horodatée (updatedAt + tombstones)
   -------------------------------------------------------------------------- */
function createEmptyDataset() {
  return {
    schemaVersion: 1,
    updatedAt: Date.now(),
    apps: {
      reminders: []
    }
  };
}

function normalizeDataset(raw) {
  if (!raw || typeof raw !== "object") return createEmptyDataset();
  const reminders = Array.isArray(raw.apps?.reminders) ? raw.apps.reminders : [];
  return {
    schemaVersion: 1,
    updatedAt: Number(raw.updatedAt) || Date.now(),
    apps: {
      ...raw.apps,
      reminders: reminders
        .filter((item) => item && typeof item.id === "string")
        .map((item) => ({
          id: item.id,
          title: String(item.title || "").trim(),
          tag: String(item.tag || "").trim(),
          priority: ["high", "medium", "low"].includes(item.priority) ? item.priority : "medium",
          dueDate: item.dueDate ? String(item.dueDate) : "",
          note: String(item.note || "").trim(),
          completed: Boolean(item.completed),
          deleted: Boolean(item.deleted),
          createdAt: Number(item.createdAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Date.now()
        }))
    }
  };
}

function loadLocalData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DATA);
    if (!raw) return createEmptyDataset();
    return normalizeDataset(JSON.parse(raw));
  } catch {
    return createEmptyDataset();
  }
}

function saveLocalData(triggerAutoSync = true) {
  state.data.updatedAt = Date.now();
  localStorage.setItem(STORAGE_KEYS.DATA, JSON.stringify(state.data));

  if (triggerAutoSync && hasValidToken() && navigator.onLine) {
    scheduleAutoSync();
  }
}

/**
 * Fusionne deux datasets sans écraser les modifications plus récentes
 * faites sur un autre appareil (Last-Write-Wins par rappel via `updatedAt`).
 */
function mergeDatasets(localData, remoteData) {
  const localNorm = normalizeDataset(localData);
  const remoteNorm = normalizeDataset(remoteData);
  const mergedMap = new Map();

  for (const item of remoteNorm.apps.reminders) {
    mergedMap.set(item.id, item);
  }

  for (const localItem of localNorm.apps.reminders) {
    const remoteItem = mergedMap.get(localItem.id);
    if (!remoteItem) {
      mergedMap.set(localItem.id, localItem);
    } else if (localItem.updatedAt > remoteItem.updatedAt) {
      mergedMap.set(localItem.id, localItem);
    } else if (localItem.updatedAt === remoteItem.updatedAt && localItem.deleted && !remoteItem.deleted) {
      mergedMap.set(localItem.id, localItem);
    }
  }

  // Purge douce des tombstones de plus de 90 jours pour garder le JSON léger
  const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;
  const cutoff = Date.now() - ninetyDaysMs;
  const mergedReminders = Array.from(mergedMap.values()).filter(
    (r) => !(r.deleted && r.updatedAt < cutoff)
  );

  return {
    schemaVersion: 1,
    updatedAt: Math.max(localNorm.updatedAt, remoteNorm.updatedAt, Date.now()),
    apps: {
      ...remoteNorm.apps,
      ...localNorm.apps,
      reminders: mergedReminders
    }
  };
}

/* --------------------------------------------------------------------------
   3. Module Rappels (CRUD, filtres, tri, rendu)
   -------------------------------------------------------------------------- */
function getVisibleReminders() {
  const query = state.searchQuery.trim().toLowerCase();

  const list = state.data.apps.reminders.filter((item) => {
    if (item.deleted) return false;
    if (state.filter === "active" && item.completed) return false;
    if (state.filter === "completed" && !item.completed) return false;

    if (query) {
      const haystack = `${item.title} ${item.tag} ${item.note}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    // En mode "Tous", les tâches en cours apparaissent toujours avant les terminées
    if (state.filter === "all" && a.completed !== b.completed) {
      return a.completed ? 1 : -1;
    }

    if (state.sortBy === "priority") {
      const diff = (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
      if (diff !== 0) return diff;
      return b.updatedAt - a.updatedAt;
    }

    if (state.sortBy === "dueDate") {
      if (a.dueDate && b.dueDate) {
        const cmp = a.dueDate.localeCompare(b.dueDate);
        if (cmp !== 0) return cmp;
      } else if (a.dueDate && !b.dueDate) {
        return -1;
      } else if (!a.dueDate && b.dueDate) {
        return 1;
      }
      return (PRIORITY_WEIGHT[b.priority] || 0) - (PRIORITY_WEIGHT[a.priority] || 0);
    }

    return b.updatedAt - a.updatedAt;
  });

  return list;
}

function renderStats() {
  const activeReminders = state.data.apps.reminders.filter((r) => !r.deleted);
  const total = activeReminders.length;
  const done = activeReminders.filter((r) => r.completed).length;
  const inProgress = total - done;
  const high = activeReminders.filter((r) => !r.completed && r.priority === "high").length;

  dom.statTotal.textContent = String(total);
  dom.statActive.textContent = String(inProgress);
  dom.statDone.textContent = String(done);
  dom.statHigh.textContent = String(high);
}

function renderReminders(highlightCompletedId = null) {
  renderStats();
  const items = getVisibleReminders();

  if (items.length === 0) {
    dom.remindersList.innerHTML = "";
    dom.emptyState.hidden = false;
    return;
  }

  dom.emptyState.hidden = true;
  dom.remindersList.innerHTML = items
    .map((item, idx) => {
      const overdue = isOverdue(item.dueDate, item.completed);
      const animClass = highlightCompletedId === item.id ? " anim-complete" : "";
      const completedClass = item.completed ? " is-completed" : "";

      const dueBadge = item.dueDate
        ? `<span class="pill pill-due${overdue ? " is-overdue" : ""}"><span>${overdue ? "En retard · " : ""}${escapeHtml(formatShortDate(item.dueDate))}</span></span>`
        : "";

      const tagBadge = item.tag
        ? `<span class="pill pill-tag"><span>#${escapeHtml(item.tag)}</span></span>`
        : "";

      const noteHtml = item.note
        ? `<p class="reminder-note">${escapeHtml(item.note)}</p>`
        : "";

      return `
        <li
          class="reminder-card${completedClass}${animClass}"
          data-id="${escapeHtml(item.id)}"
          data-priority="${escapeHtml(item.priority)}"
          style="--stagger-index:${Math.min(idx, 10)}"
        >
          <button
            class="check-btn"
            type="button"
            data-action="toggle"
            aria-label="${item.completed ? "Marquer comme en cours" : "Marquer comme terminé"}"
            aria-pressed="${item.completed ? "true" : "false"}"
          >
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="square">
              <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
          </button>

          <div class="reminder-body">
            <div class="reminder-top">
              <h3 class="reminder-title">${escapeHtml(item.title)}</h3>
            </div>
            ${noteHtml}
            <div class="reminder-meta">
              <span class="pill pill-prio-${escapeHtml(item.priority)}"><span>${escapeHtml(PRIORITY_LABEL[item.priority])}</span></span>
              ${tagBadge}
              ${dueBadge}
            </div>
          </div>

          <div class="reminder-actions">
            <button class="card-action-btn" type="button" data-action="edit" title="Modifier" aria-label="Modifier ce rappel">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
            <button class="card-action-btn is-delete" type="button" data-action="delete" title="Supprimer" aria-label="Supprimer ce rappel">
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2">
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14H6L5 6" />
              </svg>
            </button>
          </div>
        </li>
      `;
    })
    .join("");
}

function openReminderModal(reminder = null) {
  dom.reminderForm.reset();
  if (reminder) {
    dom.modalTitle.textContent = "MODIFIER LE RAPPEL";
    dom.fieldId.value = reminder.id;
    dom.fieldTitle.value = reminder.title;
    dom.fieldTag.value = reminder.tag || "";
    dom.fieldPriority.value = reminder.priority || "medium";
    dom.fieldDue.value = reminder.dueDate || "";
    dom.fieldNote.value = reminder.note || "";
  } else {
    dom.modalTitle.textContent = "NOUVEAU RAPPEL";
    dom.fieldId.value = "";
    dom.fieldPriority.value = "medium";
  }
  dom.reminderModal.hidden = false;
  dom.fieldTitle.focus();
}

function closeReminderModal() {
  dom.reminderModal.hidden = true;
}

function upsertReminder(payload) {
  const now = Date.now();
  const list = state.data.apps.reminders;

  if (payload.id) {
    const existing = list.find((r) => r.id === payload.id);
    if (existing) {
      existing.title = payload.title;
      existing.tag = payload.tag;
      existing.priority = payload.priority;
      existing.dueDate = payload.dueDate;
      existing.note = payload.note;
      existing.updatedAt = now;
      saveLocalData();
      renderReminders();
      showToast("Rappel mis à jour");
      return;
    }
  }

  list.unshift({
    id: generateId(),
    title: payload.title,
    tag: payload.tag,
    priority: payload.priority,
    dueDate: payload.dueDate,
    note: payload.note,
    completed: false,
    deleted: false,
    createdAt: now,
    updatedAt: now
  });

  saveLocalData();
  renderReminders();
  showToast("Nouveau rappel ajouté");
}

function toggleReminder(id) {
  const item = state.data.apps.reminders.find((r) => r.id === id && !r.deleted);
  if (!item) return;

  item.completed = !item.completed;
  item.updatedAt = Date.now();
  saveLocalData();
  renderReminders(item.completed ? id : null);
  showToast(item.completed ? "Mission accomplie !" : "Rappel réactivé");
}

function deleteReminder(id, cardEl) {
  const item = state.data.apps.reminders.find((r) => r.id === id && !r.deleted);
  if (!item) return;

  const commitDelete = () => {
    // Suppression douce (tombstone) pour propager la suppression sur Google Drive
    item.deleted = true;
    item.updatedAt = Date.now();
    saveLocalData();
    renderReminders();
    showToast("Rappel supprimé");
  };

  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (cardEl && !prefersReduced) {
    cardEl.classList.add("anim-delete");
    window.setTimeout(commitDelete, 240);
  } else {
    commitDelete();
  }
}

/* --------------------------------------------------------------------------
   4. Synchronisation Google Drive v3 via Google Identity Services (GIS)
   -------------------------------------------------------------------------- */
function restoreSessionToken() {
  try {
    const cached = sessionStorage.getItem(STORAGE_KEYS.TOKEN_CACHE);
    if (!cached) return;
    const parsed = JSON.parse(cached);
    if (parsed.accessToken && parsed.tokenExpiresAt > Date.now()) {
      state.sync.accessToken = parsed.accessToken;
      state.sync.tokenExpiresAt = parsed.tokenExpiresAt;
    } else if (parsed.accessToken) {
      // Un token existait dans cette session mais a expiré
      sessionStorage.removeItem(STORAGE_KEYS.TOKEN_CACHE);
      setSyncStatus("expired");
    }
  } catch {
    sessionStorage.removeItem(STORAGE_KEYS.TOKEN_CACHE);
  }
}

function persistSessionToken(token, expiresInSeconds) {
  const expiresAt = Date.now() + Math.max(60, Number(expiresInSeconds || 3600) - 60) * 1000;
  state.sync.accessToken = token;
  state.sync.tokenExpiresAt = expiresAt;
  sessionStorage.setItem(
    STORAGE_KEYS.TOKEN_CACHE,
    JSON.stringify({ accessToken: token, tokenExpiresAt: expiresAt })
  );
}

function clearSessionToken() {
  state.sync.accessToken = null;
  state.sync.tokenExpiresAt = 0;
  sessionStorage.removeItem(STORAGE_KEYS.TOKEN_CACHE);
}

function hasValidToken() {
  return Boolean(state.sync.accessToken && Date.now() < state.sync.tokenExpiresAt);
}

function setSyncStatus(status) {
  state.sync.status = status;
  dom.syncBadge.dataset.state = status;

  const labels = {
    offline: "Hors ligne",
    synced: "Synchronisé",
    syncing: "Sync en cours…",
    expired: "Session expirée"
  };

  dom.syncStatusText.textContent = labels[status] || "Hors ligne";
  dom.syncLastTime.textContent = formatSyncTime(state.sync.lastSyncAt);
  dom.btnDriveSync.classList.toggle("is-spinning", status === "syncing");

  if (status === "synced") {
    dom.btnDriveSyncLabel.textContent = "Sync Google Drive";
  } else if (status === "expired") {
    dom.btnDriveSyncLabel.textContent = "Reconnecter Google Drive";
  } else {
    dom.btnDriveSyncLabel.textContent = "Connecter / Sync Google Drive";
  }
}

function initGoogleTokenClient() {
  if (!window.google || !window.google.accounts || !window.google.accounts.oauth2) {
    return false;
  }
  if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID === "TON_CLIENT_ID_ICI") {
    return false;
  }

  state.sync.tokenClient = window.google.accounts.oauth2.initTokenClient({
    client_id: GOOGLE_CLIENT_ID,
    scope: DRIVE_SCOPE,
    callback: async (tokenResponse) => {
      if (tokenResponse.error) {
        showToast("Connexion Google annulée ou refusée", true);
        setSyncStatus(navigator.onLine ? "expired" : "offline");
        return;
      }
      persistSessionToken(tokenResponse.access_token, tokenResponse.expires_in);
      await syncWithGoogleDrive();
    }
  });
  return true;
}

async function handleDriveSyncClick() {
  if (!navigator.onLine) {
    setSyncStatus("offline");
    showToast("Mode hors ligne : tes rappels restent sauvés localement", true);
    return;
  }

  if (!GOOGLE_CLIENT_ID || GOOGLE_CLIENT_ID === "TON_CLIENT_ID_ICI") {
    showToast("Configure GOOGLE_CLIENT_ID en haut de app.js", true);
    return;
  }

  if (hasValidToken()) {
    await syncWithGoogleDrive();
    return;
  }

  if (!state.sync.tokenClient && !initGoogleTokenClient()) {
    showToast("Script Google Identity indisponible — vérifie ta connexion", true);
    return;
  }

  // Ouvre le flux OAuth 2.0 côté client (sans serveur)
  state.sync.tokenClient.requestAccessToken({
    prompt: state.sync.status === "expired" ? "" : "consent"
  });
}

function scheduleAutoSync() {
  window.clearTimeout(state.sync.autoSyncTimer);
  state.sync.autoSyncTimer = window.setTimeout(() => {
    if (hasValidToken() && navigator.onLine) {
      syncWithGoogleDrive(true);
    }
  }, 1500);
}

async function driveFetch(url, options = {}) {
  if (!hasValidToken()) {
    clearSessionToken();
    setSyncStatus("expired");
    throw new Error("TOKEN_EXPIRED");
  }

  const headers = new Headers(options.headers || {});
  headers.set("Authorization", `Bearer ${state.sync.accessToken}`);

  const response = await fetch(url, { ...options, headers });

  if (response.status === 401) {
    clearSessionToken();
    setSyncStatus("expired");
    throw new Error("TOKEN_EXPIRED");
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`DRIVE_HTTP_${response.status}: ${errText}`);
  }

  return response;
}

async function findDriveFileId() {
  if (state.sync.driveFileId) {
    try {
      const checkRes = await driveFetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(state.sync.driveFileId)}?fields=id,trashed`
      );
      const fileMeta = await checkRes.json();
      if (fileMeta && fileMeta.id && !fileMeta.trashed) {
        return fileMeta.id;
      }
    } catch (err) {
      if (err.message === "TOKEN_EXPIRED") throw err;
      state.sync.driveFileId = null;
      localStorage.removeItem(STORAGE_KEYS.DRIVE_FILE_ID);
    }
  }

  const query = encodeURIComponent(`name='${DRIVE_FILENAME}' and trashed=false`);
  const listRes = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?q=${query}&spaces=drive&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc&pageSize=1`
  );
  const data = await listRes.json();
  const found = data.files && data.files[0];

  if (found && found.id) {
    state.sync.driveFileId = found.id;
    localStorage.setItem(STORAGE_KEYS.DRIVE_FILE_ID, found.id);
    return found.id;
  }
  return null;
}

async function downloadDriveFile(fileId) {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`
  );
  const text = await res.text();
  if (!text.trim()) return createEmptyDataset();
  return normalizeDataset(JSON.parse(text));
}

async function createDriveFile(payloadObj) {
  const boundary = "-------naelHubP3RBoundary314159";
  const metadata = {
    name: DRIVE_FILENAME,
    mimeType: "application/json"
  };

  const multipartBody =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(payloadObj, null, 2)}\r\n` +
    `--${boundary}--`;

  const res = await driveFetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,modifiedTime",
    {
      method: "POST",
      headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
      body: multipartBody
    }
  );
  const created = await res.json();
  state.sync.driveFileId = created.id;
  localStorage.setItem(STORAGE_KEYS.DRIVE_FILE_ID, created.id);
  return created.id;
}

async function updateDriveFile(fileId, payloadObj) {
  await driveFetch(
    `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id,modifiedTime`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify(payloadObj, null, 2)
    }
  );
}

async function syncWithGoogleDrive(silent = false) {
  if (state.sync.isSyncing) return;
  if (!navigator.onLine) {
    setSyncStatus("offline");
    return;
  }

  state.sync.isSyncing = true;
  setSyncStatus("syncing");

  try {
    const fileId = await findDriveFileId();

    if (fileId) {
      const remoteData = await downloadDriveFile(fileId);
      state.data = mergeDatasets(state.data, remoteData);
      saveLocalData(false);
      await updateDriveFile(fileId, state.data);
    } else {
      await createDriveFile(state.data);
    }

    state.sync.lastSyncAt = Date.now();
    localStorage.setItem(STORAGE_KEYS.LAST_SYNC, String(state.sync.lastSyncAt));
    renderReminders();
    setSyncStatus("synced");

    if (!silent) {
      showToast("Google Drive synchronisé");
    }
  } catch (err) {
    if (err.message === "TOKEN_EXPIRED") {
      setSyncStatus("expired");
      if (!silent) showToast("Session Google expirée — reconnecte-toi", true);
    } else if (!navigator.onLine) {
      setSyncStatus("offline");
    } else {
      console.error("Erreur sync Google Drive:", err);
      setSyncStatus("offline");
      if (!silent) showToast("Échec de la synchronisation Drive", true);
    }
  } finally {
    state.sync.isSyncing = false;
  }
}

/* --------------------------------------------------------------------------
   5. Icône PNG iOS générée localement (pour un rendu net sur écran d'accueil iPhone)
   -------------------------------------------------------------------------- */
function generateAppleTouchIconPng() {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 180;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#0B1B3B";
    ctx.fillRect(0, 0, 180, 180);

    ctx.fillStyle = "rgba(0, 212, 255, 0.25)";
    ctx.beginPath();
    ctx.moveTo(0, 180);
    ctx.lineTo(180, 0);
    ctx.lineTo(180, 56);
    ctx.lineTo(56, 180);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#00D4FF";
    ctx.fillRect(24, 146, 132, 9);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "italic 900 108px 'Barlow Condensed', Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", 90, 88);

    const link = document.getElementById("apple-touch-icon");
    if (link) {
      link.href = canvas.toDataURL("image/png");
    }
  } catch {
    // Fallback SVG déjà en place dans index.html
  }
}

/* --------------------------------------------------------------------------
   6. Navigation Hub & Liaison des événements
   -------------------------------------------------------------------------- */
function switchHubApp(appName) {
  state.activeApp = appName;
  dom.hubNavBtns.forEach((btn) => {
    const active = btn.dataset.app === appName;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-current", active ? "page" : "false");
  });

  dom.appViews.forEach((view) => {
    const active = view.dataset.view === appName;
    view.hidden = !active;
    view.classList.toggle("is-active", active);
  });

  if (dom.btnFabNew) {
    dom.btnFabNew.style.display = appName === "reminders" ? "" : "none";
  }
}

function bindEvents() {
  // Navigation Hub
  dom.hubNavBtns.forEach((btn) => {
    btn.addEventListener("click", () => switchHubApp(btn.dataset.app));
  });

  // Modale appareil
  dom.btnEditDevice.addEventListener("click", openDeviceModal);
  dom.btnCloseDeviceModal.addEventListener("click", closeDeviceModal);
  dom.deviceModal.addEventListener("click", (e) => {
    if (e.target === dom.deviceModal) closeDeviceModal();
  });

  dom.deviceForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = dom.fieldDeviceName.value.trim();
    if (val) {
      localStorage.setItem(STORAGE_KEYS.DEVICE_OVERRIDE, val);
    } else {
      localStorage.removeItem(STORAGE_KEYS.DEVICE_OVERRIDE);
    }
    renderDeviceGreeting();
    closeDeviceModal();
    showToast("Nom d'appareil enregistré");
  });

  dom.btnResetDevice.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEYS.DEVICE_OVERRIDE);
    renderDeviceGreeting();
    closeDeviceModal();
    showToast("Détection automatique restaurée");
  });

  // Filtres, recherche et tri
  dom.filterTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      state.filter = tab.dataset.filter;
      dom.filterTabs.forEach((t) => {
        const isCurrent = t === tab;
        t.classList.toggle("is-active", isCurrent);
        t.setAttribute("aria-selected", String(isCurrent));
      });
      renderReminders();
    });
  });

  dom.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderReminders();
  });

  dom.sortSelect.addEventListener("change", (e) => {
    state.sortBy = e.target.value;
    renderReminders();
  });

  // Création / Édition de rappel
  dom.btnNewReminder.addEventListener("click", () => openReminderModal());
  dom.btnFabNew.addEventListener("click", () => openReminderModal());
  dom.btnCloseModal.addEventListener("click", closeReminderModal);
  dom.btnCancelModal.addEventListener("click", closeReminderModal);
  dom.reminderModal.addEventListener("click", (e) => {
    if (e.target === dom.reminderModal) closeReminderModal();
  });

  dom.reminderForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = dom.fieldTitle.value.trim();
    if (!title) return;

    upsertReminder({
      id: dom.fieldId.value || null,
      title,
      tag: dom.fieldTag.value.trim(),
      priority: dom.fieldPriority.value,
      dueDate: dom.fieldDue.value,
      note: dom.fieldNote.value.trim()
    });
    closeReminderModal();
  });

  // Actions sur les cartes (délégation d'événement)
  dom.remindersList.addEventListener("click", (e) => {
    const actionBtn = e.target.closest("[data-action]");
    if (!actionBtn) return;
    const card = actionBtn.closest(".reminder-card");
    if (!card) return;
    const id = card.dataset.id;
    const action = actionBtn.dataset.action;

    if (action === "toggle") {
      toggleReminder(id);
    } else if (action === "edit") {
      const reminder = state.data.apps.reminders.find((r) => r.id === id && !r.deleted);
      if (reminder) openReminderModal(reminder);
    } else if (action === "delete") {
      deleteReminder(id, card);
    }
  });

  // Bouton Google Drive Sync
  dom.btnDriveSync.addEventListener("click", handleDriveSyncClick);

  // Raccourcis clavier (Échap pour fermer les modales)
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!dom.reminderModal.hidden) closeReminderModal();
      if (!dom.deviceModal.hidden) closeDeviceModal();
    }
  });

  // Gestion réseau temps réel
  window.addEventListener("offline", () => {
    setSyncStatus("offline");
    showToast("Connexion perdue — mode hors ligne actif");
  });

  window.addEventListener("online", () => {
    if (hasValidToken()) {
      syncWithGoogleDrive(true);
    } else if (state.sync.lastSyncAt) {
      setSyncStatus("expired");
    }
  });

  // Surveillance d'expiration de token
  window.setInterval(() => {
    if (state.sync.accessToken && Date.now() >= state.sync.tokenExpiresAt) {
      clearSessionToken();
      if (navigator.onLine) setSyncStatus("expired");
    }
  }, 30000);
}

/* --------------------------------------------------------------------------
   7. Enregistrement du Service Worker & Initialisation
   -------------------------------------------------------------------------- */
function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./service-worker.js").catch((err) => {
        console.warn("Service Worker non enregistré:", err);
      });
    });
  }
}

function dismissIntroOverlay() {
  if (!dom.intro) return;
  const prefersReduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (prefersReduced) {
    dom.intro.classList.add("is-done");
    return;
  }
  window.setTimeout(() => dom.intro.classList.add("is-done"), 1000);
}

function init() {
  dismissIntroOverlay();
  generateAppleTouchIconPng();
  renderDeviceGreeting();
  restoreSessionToken();

  if (!navigator.onLine) {
    setSyncStatus("offline");
  } else if (hasValidToken()) {
    setSyncStatus("synced");
    syncWithGoogleDrive(true);
  } else if (state.sync.status !== "expired") {
    setSyncStatus("offline");
  }

  renderReminders();
  bindEvents();
  registerServiceWorker();
}

document.addEventListener("DOMContentLoaded", init);
