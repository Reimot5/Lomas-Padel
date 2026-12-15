// Genera el SQL de un torneo de ejemplo: 24 parejas (8 cabezas de serie), 2 canchas,
// jueves a domingo, con disponibilidades variadas para ejercitar el motor de programación.
//
// Uso (en el VPS):
//   node backend/scripts/demo-data.mjs | docker exec -i lomas-padel-db psql -U lomas -d lomas_padel
// Solo carga si no hay parejas ni canchas (no pisa datos reales).

const START = process.argv[2] ?? "2026-12-17"; // jueves
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const [THU, FRI, SAT, SUN] = [0, 1, 2, 3].map((n) => addDays(START, n));
const h = (x) => Math.round(x * 60);
const q = (s) => `'${s.replace(/'/g, "''")}'`;

const players = [
  ["Juan Pérez", "Martín Gómez"], ["Lucas Fernández", "Diego Rodríguez"], ["Santiago López", "Matías Martínez"],
  ["Nicolás García", "Federico Sánchez"], ["Tomás Romero", "Agustín Díaz"], ["Facundo Álvarez", "Joaquín Torres"],
  ["Ignacio Ruiz", "Franco Ramírez"], ["Gonzalo Flores", "Pablo Acosta"], ["Ezequiel Benítez", "Leandro Medina"],
  ["Maximiliano Herrera", "Sebastián Suárez"], ["Alejandro Aguirre", "Emiliano Giménez"], ["Bruno Molina", "Gastón Silva"],
  ["Cristian Castro", "Ramiro Rojas"], ["Hernán Ortiz", "Mariano Núñez"], ["Rodrigo Luna", "Lautaro Juárez"],
  ["Fernando Cabrera", "Andrés Ríos"], ["Germán Morales", "Damián Ferreyra"], ["Claudio Godoy", "Walter Peralta"],
  ["Valentín Sosa", "Thiago Vega"], ["Marcos Castillo", "Esteban Ledesma"], ["Julián Quiroga", "Patricio Vera"],
  ["Mauro Domínguez", "Daniel Ponce"], ["Ariel Figueroa", "Leonardo Ojeda"], ["Gustavo Paz", "Jorge Carrizo"],
];

// perfiles de disponibilidad para jueves y viernes (fase de zonas)
const profiles = {
  todo: [[THU, 13, 24], [FRI, 13, 24]],
  tardeNoche: [[THU, 16, 24], [FRI, 16, 24]],
  noche: [[THU, 19, 24], [FRI, 19, 24]],
  soloJueves: [[THU, 13, 24]],
  soloViernes: [[FRI, 15, 24]],
  cruzado: [[THU, 20, 24], [FRI, 13, 19]],
  juevesTarde: [[THU, 13, 19], [FRI, 19, 24]],
};
const weekendFull = [[SAT, 10, 24], [SUN, 10, 22]];
const weekendLate = [[SAT, 14, 24], [SUN, 10, 22]];

// [perfil de zonas, perfil de fin de semana, cabeza de serie]
const plan = [
  ["todo", weekendFull, 1], ["tardeNoche", weekendFull, 2], ["noche", weekendFull, 3], ["todo", weekendLate, 4],
  ["tardeNoche", weekendFull, 5], ["cruzado", weekendFull, 6], ["noche", weekendFull, 7], ["todo", weekendFull, 8],
  ["tardeNoche", weekendFull], ["noche", weekendLate], ["soloJueves", weekendFull], ["todo", weekendFull],
  ["tardeNoche", weekendFull], ["juevesTarde", weekendFull], ["noche", weekendFull], ["soloViernes", weekendLate],
  ["todo", weekendFull], ["tardeNoche", weekendFull], ["noche", weekendFull], ["cruzado", weekendLate],
  ["todo", weekendFull], ["tardeNoche", weekendFull], ["noche", weekendFull], ["tardeNoche", weekendFull],
];

const courtSlots = [[THU, 13, 24], [FRI, 13, 24], [SAT, 10, 24], [SUN, 10, 22]];

const out = [];
out.push("BEGIN;");
out.push(`DO $$ BEGIN
  IF (SELECT count(*) FROM pair) > 0 OR (SELECT count(*) FROM court) > 0 THEN
    RAISE EXCEPTION 'Ya hay parejas o canchas cargadas: no se cargan datos de ejemplo';
  END IF;
END $$;`);
out.push(`UPDATE tournament SET start_date = ${q(THU)}, end_date = ${q(SUN)}, slot_minutes = 90, min_rest_minutes = 90, updated_at = now();`);
// la columna zone_end_date existe desde la migración 0002
out.push(`DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'tournament' AND column_name = 'zone_end_date') THEN
    EXECUTE 'UPDATE tournament SET zone_end_date = ${q(FRI).replace(/'/g, "''")}';
  END IF;
END $$;`);

for (const name of ["Cancha 1", "Cancha 2"]) {
  out.push(`INSERT INTO court (name, active) VALUES (${q(name)}, true);`);
  for (const [d, a, b] of courtSlots) {
    out.push(`INSERT INTO court_availability (court_id, date, start_min, end_min) SELECT id, ${q(d)}, ${h(a)}, ${h(b)} FROM court WHERE name = ${q(name)};`);
  }
}

players.forEach(([p1, p2], i) => {
  const [profile, weekend, seed] = plan[i];
  out.push(`INSERT INTO pair (player1, player2, seed) VALUES (${q(p1)}, ${q(p2)}, ${seed ?? "NULL"});`);
  for (const [d, a, b] of [...profiles[profile], ...weekend]) {
    out.push(
      `INSERT INTO pair_availability (pair_id, date, start_min, end_min) SELECT id, ${q(d)}, ${h(a)}, ${h(b)} FROM pair WHERE player1 = ${q(p1)} AND player2 = ${q(p2)};`,
    );
  }
});
out.push("COMMIT;");
console.log(out.join("\n"));
