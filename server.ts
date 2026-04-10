import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import { reconcile } from "./src/lib/reconciliation.ts";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '50mb' }));

  // API routes
  app.post("/api/reconcile", (req, res) => {
    try {
      const { bankData, invoiceData, customRules } = req.body;

      if (!bankData || !invoiceData || !Array.isArray(bankData) || !Array.isArray(invoiceData)) {
        return res.status(400).json({ error: "Invalid or missing bank or invoice data" });
      }

      const results = reconcile(bankData, invoiceData, customRules || []);
      res.json({ results });
    } catch (error) {
      console.error("Reconciliation error:", error);
      res.status(500).json({ error: "Internal server error during reconciliation" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
