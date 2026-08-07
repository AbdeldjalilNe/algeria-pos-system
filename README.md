# 🛒 Dz POS Pro — Desktop Point-of-Sale System

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-v41.2.1-47848F.svg?logo=electron)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-v19.2.4-61DAFB.svg?logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-v8.0.4-646CFF.svg?logo=vite)](https://vitejs.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4.2.2-06B6D4.svg?logo=tailwindcss)](https://tailwindcss.com/)
[![Prisma](https://img.shields.io/badge/Prisma-v6.4.0-2D3748.svg?logo=prisma)](https://www.prisma.io/)

> **Dz POS Pro (نظام نقطة البيع الاحترافي للمحلات الجزائرية)** is a modern, high-performance, desktop Point-of-Sale (POS) and store management application designed specifically for retail stores, superettes, and commercial businesses in Algeria.

---

## 🌟 Highlights & Key Features

### ⚡ Cashier & POS Terminal
* **Fast Barcode Checkout**: Real-time barcode scanner support with rapid keyboard shortcuts (`F1` Cash Pay, `F3` Credit Pay, `F4` Quick Search).
* **Thermal Receipt Printing**: Native 80mm thermal receipt rendering and printing integration.
* **Smart Cart Management**: Persistent cart across session navigation, automatic stock checking, and quantity adjustments.

### 💳 Customer Debt Tracking (Crédit / الكريدي)
* **Dedicated Debt Ledger**: Full tracking of customer credit balances, payments, and history.
* **Automated Customer Numbering**: Fast customer selection and debt limit protection.

### 📦 Inventory & Alert Management
* **Stock Control**: Cost price, selling price, alert stock levels, barcode generation, and expiry date monitoring.
* **Category Organization**: Structured product catalog with real-time stock alerts for low inventory.

### 🚚 Supplier & Expense Management
* **Supplier Purchases**: Track supplier invoices, partial payments, and total unpaid balances.
* **Business Expenses**: Record daily operational expenses with summary metrics.

### 📊 Analytics & Reporting
* **Interactive Dashboard**: Visual charts for revenue, net profit, top-selling products, and expense breakdowns powered by **Recharts**.
* **Excel Export**: One-click dataset exports to `.xlsx` formatted spreadsheets via **SheetJS (xlsx)**.

### 🔐 Security & Multi-User Access
* **Role-Based Access Control**: Cashier and Administrator permissions with audit logging (`AuditLog`).
* **Offline-First SQLite Backend**: Embedded database ensuring zero downtime during internet outages.

### 🌐 Bilingual & Modern UI
* **RTL & LTR Support**: Full Arabic (العربية) and English language toggling.
* **Dark / Light Theme**: Premium glassmorphism design system built with Tailwind CSS.

---

## 🛠️ Tech Stack

| Domain | Technology | Description |
| :--- | :--- | :--- |
| **Desktop Shell** | [Electron v41](https://www.electronjs.org/) | Cross-platform desktop runtime environment |
| **Frontend Framework** | [React v19](https://react.dev/) | Dynamic, component-driven user interface |
| **Build Tool** | [Vite v8](https://vitejs.dev/) | Lightning-fast HMR and bundle compilation |
| **Styling** | [Tailwind CSS v4](https://tailwindcss.com/) | Modern utility-first styling with custom glassmorphism theme |
| **Database & ORM** | [Prisma v6](https://www.prisma.io/) + SQLite | Embedded relational database engine |
| **Charts & Data** | [Recharts](https://recharts.org/) & [XLSX](https://github.com/SheetJS/sheetjs) | Interactive data visualizations & spreadsheet generation |
| **Barcodes** | [React-Barcode](https://github.com/kciter/react-barcode) | SVG/Canvas barcode generation and printing |
| **Packaging** | [Electron Builder](https://www.electron.build/) | Executable bundler & NSIS Windows Installer generator |

---

## 🏗️ Architecture Overview

The application follows Electron's secure IPC (Inter-Process Communication) architectural pattern separating the Renderer Process from the Node Main Process:

```mermaid
flowchart TD
    subgraph Frontend["React 19 Renderer (Vite)"]
        UI["Tailwind UI Components"] --> AppContext["AppProvider State Context"]
        AppContext --> BridgeCalls["window.electronAPI (IPC Invoker)"]
    end

    subgraph Preload["Preload Bridge (preload.cjs)"]
        BridgeCalls --> ContextBridge["contextBridge.exposeInMainWorld"]
    end

    subgraph Backend["Electron Main Process (main.cjs)"]
        ContextBridge --> IPCHandlers["ipcMain.handle / ipcMain.on"]
        IPCHandlers --> PrismaClient["Prisma Client"]
        PrismaClient --> SQLite[("dev.db (SQLite Database)")]
        IPCHandlers --> FileSystem["Native File System / Printing API"]
    end
```

---

## 📁 Project Structure

```text
algeria-pos-system/
├── .env.example            # Environment variables configuration template
├── .gitignore              # Standard git exclusion rules
├── LICENSE                 # MIT License file
├── README.md               # Project documentation
├── eslint.config.js        # ESLint flat configuration
├── index.html              # Vite entry HTML
├── main.cjs                # Electron main process (IPC handlers & SQLite setup)
├── package.json            # Node.js dependencies and scripts
├── preload.cjs             # Secure ContextBridge preload script
├── clean_db.cjs            # Database cleanup maintenance script
├── seed-admin.cjs          # Initial admin user seeding script
├── vite.config.js          # Vite build & plugin configuration
├── build/                  # Application icons & build assets
│   └── icon.png            # App logo icon
├── prisma/                 # Database schema & migrations
│   └── schema.prisma       # Prisma data model definition
├── public/                 # Static web assets & icons
│   ├── favicon.svg
│   ├── icons.svg
│   └── logo.png
└── src/                    # React source code
    ├── App.jsx             # Main router & app layout entry
    ├── index.css           # Global Tailwind CSS styles & animations
    ├── main.jsx            # React DOM root entry point
    ├── assets/             # Component assets
    ├── context/            # Global application state management
    │   └── AppProvider.jsx # Context provider (Auth, Cart, Settings, i18n)
    └── components/         # Modular UI components
        ├── auth/           # Login screen component
        ├── barcodes/       # Barcode generator & batch print template
        ├── customers/      # Customer management & credit debt ledger
        ├── expenses/       # Store expense tracking
        ├── inventory/      # Stock list & product add/edit modals
        ├── layout/         # Header, Sidebar, and AppLayout shell
        ├── logs/           # System activity & audit log viewer
        ├── pos/            # Cashier checkout terminal & 80mm thermal receipt
        ├── reports/        # Revenue analytics & charts dashboard
        ├── sales/          # Sales history & invoice detail modal
        ├── settings/       # Store settings & staff management
        ├── suppliers/      # Supplier registry & purchase tracking
        └── ui/             # Reusable UI primitives (Modal, ConfirmDialog)
```

---

## ⚙️ Installation & Setup

### Prerequisites
* **Node.js**: `v18.0.0` or higher
* **npm**: `v9.0.0` or higher

### Step-by-Step Installation

1. **Clone the Repository**:
   ```bash
   git clone https://github.com/your-username/algeria-pos-system.git
   cd algeria-pos-system
   ```

2. **Install Dependencies**:
   ```bash
   npm install
   ```
   *(Note: This automatically triggers `prisma generate` via `postinstall` hook).*

3. **Configure Environment Variables**:
   Copy `.env.example` to create your local `.env` file:
   ```bash
   cp .env.example .env
   ```

4. **Initialize Database & Seed Default Admin**:
   ```bash
   npm run db:generate
   npm run db:seed
   ```

---

## 🔑 Environment Variables

The project uses `.env` for initial configuration settings. Refer to `.env.example`:

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `DATABASE_URL` | `"file:./dev.db"` | SQLite database connection string |
| `NODE_ENV` | `"development"` | Environment runtime mode (`development` / `production`) |
| `INITIAL_ADMIN_USERNAME` | `"admin"` | Username for initial admin account creation |
| `INITIAL_ADMIN_PASSWORD` | `"admin_password_change_me"` | Initial password for admin login |
| `PORT` | `5173` | Local Vite development server port |

---

## 🚀 Running Locally

Start the application in development mode with Hot Module Replacement (HMR):

```bash
npm run dev
```

This concurrently launches:
1. **Vite dev server** on `http://localhost:5173`
2. **Electron desktop window** connected to the dev server

### Default Login Credentials
* **Username**: `admin`
* **Password**: `1234` *(or the value defined in `INITIAL_ADMIN_PASSWORD`)*

---

## 🛠️ Build & Installer Packaging

### Build Windows Installer (.exe / NSIS)

To generate a standalone production installer for Windows:

```bash
npm run build
```

The output installer (`Dz POS Pro Setup.exe`) will be generated inside the `dist-electron/` folder.

### Portable Executable (Unpacked Directory)

To create an unpacked executable folder for instant execution:

```bash
npm run build:pro
```

---

## 🖼️ Screenshots

<div align="center">

### Cashier POS Terminal
![POS Terminal](https://via.placeholder.com/800x450.png?text=Dz+POS+Pro+-+Cashier+Terminal+RTL)

### Sales Analytics & Reports
![Sales Analytics](https://via.placeholder.com/800x450.png?text=Dz+POS+Pro+-+Analytics+%26+Financial+Reports)

### Inventory & Stock Control
![Inventory Management](https://via.placeholder.com/800x450.png?text=Dz+POS+Pro+-+Stock+Management)

</div>

---

## 🔮 Future Improvements

- [ ] **Cloud Synchronization**: Optional online backup & multi-device sync for multi-branch stores.
- [ ] **Mobile Companion App**: iOS/Android manager app for real-time sales monitoring.
- [ ] **Custom Invoice Designer**: Visual drag-and-drop receipt & invoice template editor.
- [ ] **Advanced Tax & Stamp Duty**: Automated Algerian stamp duty (*Droit de Timbre*) calculation for cash transactions.

---

## 🤝 Contributing

Contributions are welcome! Please follow these steps:

1. Fork the repository.
2. Create your feature branch (`git checkout -b feature/AmazingFeature`).
3. Commit your changes (`git commit -m 'Add some AmazingFeature'`).
4. Push to the branch (`git push origin feature/AmazingFeature`).
5. Open a Pull Request.

---

## 📄 License

Distributed under the MIT License. See [`LICENSE`](LICENSE) for more details.

---

## 👤 Author & Acknowledgments

**Dz POS Team**  
* Designed and built for Algerian retail merchants and superettes.

---
