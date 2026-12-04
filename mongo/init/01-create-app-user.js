// Runs once, on first start with an empty data volume, as the root user
// (docker-entrypoint-initdb.d). Creates two least privilege users on the
// application database only:
//   - the app user (readWrite): used by the running API
//   - the migration user (readWrite + dbAdmin): used only by the one shot
//     migrate service, because changing validators (collMod) needs dbAdmin
// Passwords never appear in logs.
const dbName = process.env.MONGO_APP_DB || 'formflow';
const appDb = db.getSiblingDB(dbName);

function ensureUser(userVar, passVar, roles) {
  const user = process.env[userVar];
  const pwd = process.env[passVar];
  if (!user || !pwd) throw new Error(`${userVar} and ${passVar} must be set`);
  if (appDb.getUser(user)) {
    print(`[init] user "${user}" already exists on "${dbName}", leaving it unchanged`);
    return;
  }
  appDb.createUser({ user, pwd, roles: roles.map((role) => ({ role, db: dbName })) });
  print(`[init] created user "${user}" with ${roles.join(' + ')} on "${dbName}"`);
}

ensureUser('MONGO_APP_USER', 'MONGO_APP_PASSWORD', ['readWrite']);
ensureUser('MONGO_MIGRATE_USER', 'MONGO_MIGRATE_PASSWORD', ['readWrite', 'dbAdmin']);
