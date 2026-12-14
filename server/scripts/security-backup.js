// One verified online backup before the security upgrade changes auth/file metadata.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
const file = process.env.DB_PATH;
if (file && fs.existsSync(file)) {
  const marker = path.join(path.dirname(file), '.security-upgrade-v1');
  if (!fs.existsSync(marker)) {
    const directory = path.join(path.dirname(file),'security-upgrade-backups');
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    fs.chmodSync(directory,0o700);
    const backup = path.join(directory,`before-security-${Date.now()}.db`);
    const db = new Database(file,{readonly:true,fileMustExist:true});
    try {
      await db.backup(backup);
      const copy = new Database(backup,{fileMustExist:true});
      copy.pragma('journal_mode = DELETE');
      try { if (copy.pragma('integrity_check',{simple:true}) !== 'ok') throw new Error('Backup integrity check failed'); }
      finally { copy.close(); }
      fs.chmodSync(backup,0o600);
      fs.writeFileSync(marker,'Verified pre-security-upgrade backup completed\n',{mode:0o600});
      console.info('[security] verified pre-upgrade database backup');
    } finally { db.close(); }
  }
}
