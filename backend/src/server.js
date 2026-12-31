import express from "express";
import morgan from "morgan";
import cors from "cors";
import "dotenv/config";
import { inngest, functions } from "./inngest/index.js";
import { serve } from "inngest/express";
import indexRoutes from "./routes/index.routes.js";
import chatRoutes from "./routes/chat.routes.js";
import reposRoutes from "./routes/repos.routes.js";
import { toNodeHandler } from "better-auth/node";
import { auth, requireAuth, FRONTEND_URL } from "./lib/auth.js";
import { getUsage } from "./services/rateLimit.js";

const app = express();
const PORT = process.env.PORT || 8001;

//middlewares
app.use(
  cors({
    origin: FRONTEND_URL,
    credentials: true,
    allowedHeaders: ["Content-Type", "Authorization"],
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
  }),
);

// Better Auth must be mounted before the body parsers
app.all("/api/auth/*splat", toNodeHandler(auth));

//body parsers
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

//morgan for logging
app.use(morgan("dev"));

//ingest serve routes
app.use("/api/inngest", serve({ client: inngest, functions }));

//sample route
app.get("/", (req, res) => res.send("<h2>App is up</h2>"));

//Routes
app.use("/api/index", requireAuth, indexRoutes);
app.use("/api/chat", requireAuth, chatRoutes);
app.use("/api/repos", requireAuth, reposRoutes);
// Today's usage against the daily limits
app.get("/api/usage", requireAuth, async (req, res) => {
  try {
    res.json(await getUsage(req.user.id));
  } catch (err) {
    console.error("Error loading usage:", err);
    res.status(500).json({ error: "Failed to load usage" });
  }
});

//global error handler
// app.use(errorHandler);

// connect DB

app.listen(Number(PORT), "0.0.0.0", (error) => {
  return !error
    ? console.log(`server is running at http://localhost:${PORT}`)
    : console.log(error);
});
