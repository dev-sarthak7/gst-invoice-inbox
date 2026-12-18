// Creates a user from the command line, for the first administrator of a real installation:
//   npm run add-user -- --name "Asha Kulkarni" --email asha@firm.example --role admin
// The password is asked for, so that it does not end up in the shell history.
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { MIN_PASSWORD_LENGTH } from '../src/auth/passwords.js';
import { createUser, findUserByEmail } from '../src/auth/users.js';

const { values } = parseArgs({
  options: { name: { type: 'string' }, email: { type: 'string' }, role: { type: 'string', default: 'staff' } },
});

function stop(message) {
  console.error(message);
  process.exit(1);
}

if (!values.name || !values.email) stop('Usage: npm run add-user -- --name "Full Name" --email name@example.com [--role admin|staff]');
if (!['admin', 'staff'].includes(values.role)) stop('The role must be admin or staff.');
if (findUserByEmail(values.email)) stop('A user with this email address already exists.');

const prompt = createInterface({ input: process.stdin, output: process.stdout });
const password = await prompt.question(`Password for ${values.email} (at least ${MIN_PASSWORD_LENGTH} characters, shown as you type): `);
prompt.close();
if (password.length < MIN_PASSWORD_LENGTH) stop(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);

createUser({ name: values.name, email: values.email, password, role: values.role });
console.log(`Added ${values.role} ${values.email}. An administrator assigns clients to staff in the app under Admin.`);
