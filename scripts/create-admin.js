require('dotenv').config();
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const getDatabaseConfig = require('../server/database-config');

async function main() {
  const prompt = readline.createInterface({ input: stdin, output: stdout });
  let connection;

  try {
    const name = (await prompt.question('Admin name: ')).trim();
    const email = (await prompt.question('Admin email: ')).trim().toLowerCase();
    const password = await prompt.question('Admin password (at least 8 characters): ');

    if (!name || name.length > 100 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Enter a valid name and email address.');
    }
    if (password.length < 8) {
      throw new Error('The password must be at least 8 characters.');
    }

    connection = await mysql.createConnection(getDatabaseConfig());

    const passwordHash = await bcrypt.hash(password, 12);
    await connection.execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name, email, passwordHash, 'admin']
    );
    console.log(`Admin account created for ${email}.`);
  } finally {
    prompt.close();
    if (connection) await connection.end();
  }
}

main().catch((error) => {
  console.error(`Could not create admin: ${error.message}`);
  process.exitCode = 1;
});
