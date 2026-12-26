# UMHC Treasurer Website

A modern, secure, and free financial management tool built for the UMHC Treasurer.

It is for the UMHC treasurer, and for helpers who need to look at the accounts without changing them. The treasurer imports bank statements, tags and splits transactions by category, trip and type, and analyses spending, without paying for hosting, a server or a database.

This project decouples the User Interface (the website) from the Data (Google Sheets), providing a way to manage finances without monthly fees or server costs.

## 🌟 Features

- **Dashboard:** Real-time overview of finances, including current balance and recent activity.
- **Responsive Phone Support:** Mobile-optimized layouts for core screens, including compressed controls and phone-friendly row/card views for dense data.
- **Transaction Management:**
  - Add, edit, and delete transactions (full-access mode).
  - **Split Transactions:** Break down a single bank entry into multiple categories or projects.
  - Bulk operations and filtering.
  - **Range selection:** Shift+click a transaction checkbox to select every row between the last click and the Shift click, and Ctrl/Cmd+click to toggle a single row without clearing the others. The same works in the transaction, analysis and Tags status/committee-year filter lists, Tags, Add Trip and the AI review dialog.
- **Tagging System:**
  - Robust categorisation (Category, Trip/Event, Type).
  - "Smart" relationship mapping (e.g., specific Trips belong to specific Types).
  - **Status & Committee-Year Filtering:** Filter Trip Types, Trip/Event Tags and the Trip Type drill-down together by trip status and automatically detected `N/N+1` committee year (such as `25/26` or `26/27`), with a **Current year** quick toggle, **Reset filters**, and an in-app explanation of how filtering works. Trip Type totals recalculate from matching trips, empty Trip Types hide while filtering outside Edit Mode, and unsaved status or Type edits stay visible until saved.
  - Sorting the Trip/Event table by Status or Type keeps a row in place while its status, type or name change is still pending; the new order applies after saving.
  - **AI Tag Suggestions (optional):** select transactions that are missing a tag and get proposed Trip/Event and Category values from an LLM provider, edit suggestions or pick missing tags manually in the review popup, and apply ticked rows like any other tagging. Nothing is saved without approval, and the feature stays off until a provider key is configured. Editor only.
- **Analysis:** Visual charts and data tables to track spending trends.
- **Excel Upload:** Drag-and-drop support for bank statement imports (Excel/CSV).
- **Role-Based Access:** Full-access and view-only passkeys on the same app URL.
- **Backup and Restore (owner only):** Download a versioned, checksummed JSON backup of all app data from the **Backup and restore** menu inside Google Sheets, and preview, confirm and run a fail-closed restore that replaces app data while preserving passkeys and unrelated tabs.
- **Zero Cost Hosting:**
  - **Frontend:** Hosted on GitHub Pages (or any static host).
  - **Backend:** Google Apps Script (Serverless).
  - **Database:** Google Sheets.

## 🚀 Getting Started

### Prerequisites

1. A Google Account (for the backend).
2. A web browser.

### Installation & Setup

#### 1. Backend Setup

You must first set up your own private "Database".

1. Navigate to the `google-apps-script` folder in this repository.
2. Follow the detailed [Deployment Instructions](google-apps-script/README.md) to set up your Google Sheet and deploy the API.
3. **Keep your "Web App URL" and passkeys handy.**
4. AI tag suggestions are optional. Step 5 of the same guide explains the provider key in the Apps Script Script Properties; without it the button stays disabled and the rest of the app works normally.

#### 2. Frontend Usage

1. Open the hosted website (or run locally).
2. On the first visit, you will be prompted to **Configure Connection**.
3. Enter your **Google Script Web App URL**.
4. You will then be asked to **Login**. Enter either the full-access passkey or the view-only passkey from your Google Sheet's `Config` tab.

### Running Locally

This is a static client-side application. You can run it with any static file server.

```bash
# Clone the repository
git clone https://github.com/LucasHolik/umhc-treasurer.git

# Go to the project directory
cd umhc-treasurer

# Start a simple HTTP server (Python example)
python3 -m http.server
# OR using Node.js
npx serve .
```

Or use the helper script, which serves the root on the same port: `user-scripts/serve.sh` on macOS or Linux, `user-scripts/serve.bat` on Windows.

Open your browser to `http://localhost:8000`.

The interface is responsive and supports both desktop and phone-sized screens when served locally.

### Running the Tests

The tests are for developers only; the app itself needs no install or build step.

```bash
npm install   # once
npm test      # the suite
npm run check # the tests and the format check together
```

The suite runs in Node 22.6 or later and needs no browser, Google account or backend. GitHub Actions runs the same checks on every pull request and every push to `main`, and the mirror to the UMHC repository only runs after they pass. Formatting is checked with `npm run format:check`. `user-scripts/install.sh` and `user-scripts/test.sh` (or the `.bat` versions) run the install and the tests too.

See [AGENTS.md](AGENTS.md) for the workflow, design and testing rules.

## ⚠️ Limitations

- The app must be served over `localhost` or HTTPS. Opening `index.html` from `file://` fails because of ES modules, and a plain HTTP address on the local network fails because request signing needs `crypto.subtle`.
- Backend changes are not deployed automatically: changed `.gs` files and `BackupUI.html` must be pasted into the Apps Script editor and the web app redeployed.
- Backup and restore is available only to the spreadsheet owner inside Google Sheets (**Backup and restore** menu), not from the public web app; downloaded backups are plaintext JSON and should be stored somewhere other than only the same Google Drive account.
- Google Sheets is the database, so large sheets are slower to load and Apps Script quotas apply.
- AI tag suggestions need a provider API key in the Apps Script Script Properties and the `Service_AI.gs` backend deployed; until then the button is disabled. The descriptions and amounts of the rows an editor selects are sent to that provider when they ask for suggestions.
- Interface checks (including the Google Sheets backup sidebar) are manual; the automated tests cover the logic, services and backend, not live screens. Known bugs are listed in [docs/bugs.md](docs/bugs.md).

## 🏗️ Architecture

- **Frontend:** vanilla JavaScript ES modules and plain CSS, with no framework and no build step. `src/core/` holds the store and pure logic, `src/services/` the API, auth, transaction and Excel services, and `src/features/` one folder per screen.
- **Backend:** Google Apps Script in `google-apps-script/`. Every request is signed with HMAC-SHA256 and sent as JSONP; `Code.gs` verifies the signature and role, then routes to the `Service_*` modules.
- **Database:** a Google Sheet with Finances, Tags, Split Transactions and Config tabs.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the module map, data flow and known design debt.

## 📚 Project documents

- [ARCHITECTURE.md](ARCHITECTURE.md): map of the code as it is now.
- [AGENTS.md](AGENTS.md): how work is planned, built, tested and reviewed. `CLAUDE.md` only loads it for Claude-based tools.
- [docs/rough_plan.md](docs/rough_plan.md): the end goal and phases; [docs/plan.md](docs/plan.md): the current phase; [docs/completed_plan.md](docs/completed_plan.md): finished phases.
- [docs/decisions.md](docs/decisions.md), [docs/bugs.md](docs/bugs.md) and [docs/edge_cases.md](docs/edge_cases.md): decisions, known bugs and edge cases.

## 🤝 Contributing

1. Fork the repository.
2. Create your feature branch (`git checkout -b feature/AmazingFeature`).
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`).
4. Push to the branch (`git push origin feature/AmazingFeature`).
5. Open a Pull Request.

## 📄 License

CC-BY-NC-4.0 - Lucas Holik
