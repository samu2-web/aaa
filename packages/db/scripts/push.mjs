// Aplica el esquema y despues las politicas.
//
// Son dos pasos porque son dos permisos distintos: el DDL lo corre el dueño del
// esquema, la aplicacion corre con un rol sin superusuario para que Row Level
// Security la alcance. Un superusuario se saltea las politicas y el aislamiento
// seria decorativo.
import { execFileSync } from 'node:child_process';

const owner = process.env.MIGRATE_DATABASE_URL;
if (!owner) throw new Error('Falta MIGRATE_DATABASE_URL. Copia .env.example a .env.');

const reset = process.argv.includes('--reset');
const run = (cmd, args, env) =>
  execFileSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } });

// psql habla libpq, no Prisma: `?schema=public` no es un parametro de conexion
// valido y lo rechaza. Se lo quitamos.
const libpqUrl = owner.split('?')[0];

if (reset) {
  // Vaciar, no recrear.
  //
  // `prisma db push --force-reset` tira el esquema entero, que es una operacion
  // irreversible y que Prisma -- con razon -- exige confirmar. Para volver a
  // sembrar una base de desarrollo alcanza con TRUNCATE: es mas rapido, y deja
  // en pie el esquema, las politicas de RLS y los disparadores del mayor, que
  // es justo lo que no queremos tener que reconstruir cada vez.
  console.log('\n0/2  Vaciando tablas…');
  run('psql', [libpqUrl, '-v', 'ON_ERROR_STOP=1', '-q', '-c', `
    DO $$
    DECLARE stmt text;
    BEGIN
      SELECT string_agg(format('%I', tablename), ', ') INTO stmt
        FROM pg_tables WHERE schemaname = 'public';
      IF stmt IS NOT NULL THEN
        EXECUTE 'TRUNCATE TABLE ' || stmt || ' RESTART IDENTITY CASCADE';
      END IF;
    END $$;`]);
}

console.log('\n1/2  Esquema…');
run('npx', [
  'prisma', 'db', 'push',
  '--schema', 'packages/db/prisma/schema.prisma',
  '--skip-generate',
], { DATABASE_URL: owner });

console.log('\n2/2  Politicas: exclusion por rango, mayor append-only y RLS…');
run('psql', [libpqUrl, '-v', 'ON_ERROR_STOP=1', '-q', '-f', 'packages/db/prisma/policies.sql']);

console.log('\nListo.\n');
