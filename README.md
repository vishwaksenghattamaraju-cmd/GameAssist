# GameAssist 🎮
### Your PC. Your Games. Your Performance.

GameAssist is a PC gaming companion designed to help users understand their system performance, monitor hardware resources, manage their game library, and make informed gaming decisions.

It combines system monitoring, game compatibility analysis, performance insights, and an AI-powered gaming assistant in one application.

## ✨ Features

- **Dashboard:** View essential system information and performance metrics.
- **Performance Monitoring:** Monitor CPU, GPU, RAM, and other hardware resources.
- **Hardware Details:** Explore your system specifications.
- **Game Compatibility:** Check game compatibility using available hardware information.
- **Game Library:** Add and launch games directly from the application.
- **Process Monitor:** Observe running processes and their resource usage.
- **Performance Analyzer:** Get insights into potential system performance bottlenecks.
- **Gaming Assistant:** Get hardware-aware gaming assistance with optional external AI integration and offline fallback.
- **Desktop Application:** Use GameAssist as a native Windows desktop application.

## 🛠️ Tech Stack

**Frontend**
- React
- TypeScript
- Vite
- Tailwind CSS

**Backend**
- Python
- FastAPI

**Desktop**
- Electron
- PyInstaller
- Electron Builder

**AI Integration**
- Google Gemini API
- Offline rule-based assistant fallback

**Deployment**
- Vercel
- Render

## 🏗️ Architecture

GameAssist supports two execution environments:

**Web Application**
- React frontend
- FastAPI backend hosted separately
- External AI integration through the backend

**Windows Desktop Application**
- Electron desktop interface
- Locally bundled Python backend
- IPC communication between the desktop frontend and backend
- Optional external AI integration

## 🚀 Getting Started

### Prerequisites
- Node.js and npm
- Python
- Git

### Clone the repository

```bash
git clone https://github.com/vishwaksenghattamaraju-cmd/GameAssist.git
cd GameAssist
```

### Install frontend dependencies

```bash
npm install
```

### Configure environment variables

Use `.env.example` as a reference and create your local environment configuration.

Never commit API keys, passwords, or private credentials.

### Run the frontend

```bash
npm run dev
```

For backend setup, install the dependencies listed in `backend/requirements.txt` and configure the required environment variables.

Refer to the project configuration for the exact backend startup command.

## 🖥️ Windows Desktop Build

Build the desktop application using:

```bash
npm run build:backend
npm run dist:win
```

The generated Windows installer and portable application are placed in the `release` directory.

## 🎨 Design

GameAssist uses a **Metallic Night** visual theme, featuring a dark interface, champagne-gold accents, metallic details, and a minimal orbital-inspired brand identity.

## 🔐 Security

- API credentials should be stored outside source control.
- Desktop application uses context isolation and restricted IPC exposure.
- External AI credentials should never be hardcoded into the frontend.

## 📸 Screenshots

### Dashboard
![GameAssist Dashboard](screenshots/dashboard.png)

### Performance Monitor
![Performance Monitor](screenshots/performance.png)

### Game Library
![Game Library](screenshots/game-library.png)

### Gaming Assistant
![Gaming Assistant](screenshots/gaming-assistant.png)

### Hardware Details
![Hardware Details](screenshots/hardware-details.png)

## 🔗 Project Links

- GitHub Repository: https://github.com/vishwaksenghattamaraju-cmd/GameAssist
- Live Web Application: [Add verified deployment URL]
- Windows Download: [Add GitHub Releases URL]

## 👩‍💻 Developer

Developed as a personal software engineering project focused on PC performance monitoring, gaming assistance, and desktop application development.

**GameAssist — Understand your system. Optimize your experience.**