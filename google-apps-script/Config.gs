// google-apps-script/Config.gs

const FINANCE_HEADERS = [
  "Document",
  "Time-uploaded",
  "Date",
  "Description",
  "Trip/Event",
  "Category",
  "Income",
  "Expense",
  "Type",
  "Split Group ID",
];

const CONFIG = {
  SHEET_NAME: "Finances",
  TAGS_SHEET_NAME: "Tags",
  SPLIT_SHEET_NAME: "Split Transactions",
  CONFIG_SHEET: "Config",
  API_KEY_TITLE_CELL: "A1",
  API_KEY_CELL: "A2",
  VIEW_ONLY_API_KEY_TITLE_CELL: "B1",
  VIEW_ONLY_API_KEY_CELL: "B2",
  OPENING_BALANCE_TITLE_CELL: "C1",
  OPENING_BALANCE_CELL: "C2",
  API_KEY_TITLE: "Passkey",
  VIEW_ONLY_API_KEY_TITLE: "View Only Passkey",
  OPENING_BALANCE_TITLE: "Initial Balance",
  // How long a request waits for the script lock (Service_Lock). Must stay
  // well below the client timeouts in src/services/api.service.js
  // (30 s reads, 60 s writes).
  LOCK_TIMEOUT_MS: 10000,
  HEADERS: FINANCE_HEADERS,
  TAGS_HEADERS: ["Trip/Event", "Type", "Status", "Category", "Type List"],
  SPLIT_HEADERS: [...FINANCE_HEADERS, "Split Type", "Split Date"],
  SPLIT_TYPES: {
    SOURCE: "SOURCE",
    CHILD: "CHILD",
    PENDING: "PENDING",
  },
  TRIP_STATUSES: ["Active", "Completed", "Investment", "Completed Investment"],
};

// Backup and restore (Phase 11). Runs only through the bound spreadsheet UI,
// never via the public JSONP API (D-027, D-028, D-029).
const BACKUP_CONFIG = {
  FORMAT: "umhc-treasurer-backup",
  VERSION: 1,
  MAX_BYTES: 25 * 1024 * 1024, // 25 MiB
  CONFIRMATION_PHRASE: "RESTORE",
  PROPERTY_RESTORE_IN_PROGRESS: "BACKUP_RESTORE_IN_PROGRESS",
};

// AI tag suggestions (Phase 6). The provider name, model and key live in
// Script Properties so the key never reaches the sheet, the browser or the
// repository (D-019). AI_BASE_URL is optional and only replaces the registry
// base URL; the family and path always come from PROVIDERS (D-020). There is
// deliberately no default model: the deployment chooses it with AI_MODEL.
const AI_CONFIG = {
  PROPERTY_PROVIDER: "AI_PROVIDER",
  PROPERTY_MODEL: "AI_MODEL",
  PROPERTY_KEY: "AI_API_KEY",
  PROPERTY_BASE_URL: "AI_BASE_URL",
  MAX_ROWS: 25,
  MAX_DESCRIPTION_LENGTH: 200,
  // A ceiling, not a spend: the model stops when the JSON reply is complete,
  // so a larger ceiling only reduces the chance of a truncated reply.
  MAX_TOKENS: 10000,
  TEMPERATURE: 0,
  PROVIDERS: {
    deepseek: {
      family: "openai",
      baseUrl: "https://api.deepseek.com",
      path: "/chat/completions",
      // DeepSeek enables thinking mode by default. Suggestions are a short
      // classification, so reasoning tokens only add cost and delay the JSON.
      extraBody: { thinking: { type: "disabled" } },
    },
    openai: {
      family: "openai",
      baseUrl: "https://api.openai.com/v1",
      path: "/chat/completions",
    },
    openrouter: {
      family: "openai",
      baseUrl: "https://openrouter.ai/api/v1",
      path: "/chat/completions",
    },
    anthropic: {
      family: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      path: "/messages",
      // Older Claude models reject a larger max_tokens, so cap the configured
      // ceiling for this provider.
      maxOutputTokens: 8192,
    },
  },
};
