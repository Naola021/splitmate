# SplitMate — Master Plan & Progress Ledger

## Project Goal
Build a polished, responsive **SplitMate — Shared Expense Management Web Application** using **HTML, CSS, and modular JavaScript (ES Modules)** with **Nickname + CBE & Telebirr payout accounts**, real-time multi-device sync, live notifications, and **Vercel + Supabase Postgres** deployment support.

## Master Roadmap
- [x] M0–M7: Core SplitMate web app, financial engine, dual-mode SSE + Firebase support, live notifications, Firestore rules
- [x] M8: Replace Full Name with **Nickname** on registration, profile, and member invites
- [x] M9: Add optional **CBE Account** & **Telebirr** payout accounts on registration & profile, and surface copyable receiver payout chips in **Settle Up**, **Group Balances**, and **Record Repayment** modal
- [x] M10: Add **Vercel Serverless Functions** (`api/health.js`, `api/state.js`, `api/action.js`) backed by **Supabase Postgres** (`lib/supabase-db.js`, `supabase/schema.sql`, `vercel.json`, `.env.example`) sharing `lib/engine.js` with `server.js`
- [x] M11: Verify `npm run check`, `npm test` (12/12 tests), and live browser E2E flows

## Current Trajectory
Complete — ready to deploy to Vercel + Supabase Postgres.
