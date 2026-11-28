# Cue Club

A responsive snooker booking app with a Node.js/Express backend, MySQL database, Bootstrap UI, and separate customer and admin experiences.

## Requirements

- Node.js 18 or newer
- MySQL 8 or compatible

## Setup

1. Create a MySQL database and tables by running `database/schema.sql` in MySQL Workbench or with the MySQL command line.
2. Copy `.env.example` to `.env`, then set your database credentials and a long random `SESSION_SECRET`.
3. Install dependencies and start the app:

   ```sh
   npm install
   npm start
   ```

4. Open `http://localhost:3000` and create a customer account. Do not open the HTML files directly or use VS Code Live Server; registration and sign-in require the Express API on the same origin.
5. Create the first admin account from the project directory:

   ```sh
   npm run create-admin
   ```

   Follow the prompts. Admins sign in from the same login page and are sent to the admin dashboard automatically.

## Connect to Aiven MySQL

1. In the Aiven Console, open your MySQL service and copy its connection host, port, username, and password. Download the service CA certificate.
2. Copy `.env.example` to `.env`. Set `DB_HOST`, `DB_PORT`, `DB_USER`, and `DB_PASSWORD` to the Aiven values. Set `DB_NAME` to the database you will use (for example, `cue_club`).
3. Set `DB_SSL_CA` to the full path of the downloaded CA certificate, for example:

   ```text
   DB_SSL_CA=C:\Users\YourName\Downloads\ca.pem
   ```

   Keep the certificate file on your computer and do not commit it. The backend and admin setup script both use this CA to verify the TLS connection.
4. Create/select that database in Aiven, then run `database/schema.sql` against it to create the app's tables. If your Aiven account does not allow creating databases, remove the initial `CREATE DATABASE` and `USE cue_club` statements when importing the schema, and select your existing database first.
5. From the project folder run `npm install`, `npm start`, and `npm run create-admin`.

If Aiven rejects the connection, verify that the service is running and that its trusted-source/network access settings allow connections from your computer or server.

## Project layout

- `server/` — Express API, authentication, sessions, and booking rules
- `database/` — MySQL schema and initial tables
- `scripts/` — Administrative account setup utility
- `public/` — HTML pages, styles, and browser-side JavaScript

Table management, tournament hosting, and member feedback review are only available to admins. Admins can create tournaments with a future start date and a 2–64 player limit, review registrations, close registration, and generate round-robin fixtures. Odd-sized player lists include a bye in each round. Members can view tournaments, register while registration is open, and view generated fixtures. Members can submit feedback and update their name, email, or password from the dashboard. Profile changes require the current password. Deactivating a table hides it from customer booking forms while preserving existing booking records. Permanently deleting a deactivated table also deletes its rejected bookings and approved bookings whose session has ended; pending and future approved bookings must be resolved first. Pending and approved bookings reserve their time slots. Signing out ends the session and returns to the login page.

When updating an existing installation, run `database/schema.sql` to create the feedback and tournament tables. If the feedback table already exists, add the read-status field with `ALTER TABLE feedback ADD COLUMN is_read TINYINT(1) NOT NULL DEFAULT 0;`.

For production, configure HTTPS and use a persistent session store instead of Express's development memory store.
