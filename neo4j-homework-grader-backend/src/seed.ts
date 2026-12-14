// สร้างข้อมูลตัวอย่าง (HW-01 บน Social Network) เพื่อลองระบบ:  npm run seed   แล้วใน TA โหลด dataset เข้า Neo4j (POST /api/ta/datasets/ds-social/load)
import { config } from './config.js';
import { get, run, syncUsers } from './db.js';
import { nowIso } from './util.js';

syncUsers(config.taUsers);

const setup = `
CREATE (maya:Person {name:'Maya', age:29}), (anya:Person {name:'Anya', age:24}), (ben:Person {name:'Ben', age:25}),
       (kai:Person {name:'Kai', age:27}), (lee:Person {name:'Lee', age:22})
CREATE (maya)-[:FRIEND]->(anya), (maya)-[:FRIEND]->(ben), (maya)-[:FRIEND]->(kai),
       (anya)-[:FRIEND]->(ben), (anya)-[:FRIEND]->(kai), (ben)-[:FRIEND]->(kai);
`.trim();

if (!get("select 1 from datasets where id = 'ds-social'")) {
  run('insert into datasets values (?,?,?,?,?,?,?,?,?)', 'ds-social', 'Social Network', 'People, friendships, and shared interests.', 'Social graph', 5, 6, '', setup, nowIso());
}
if (!get("select 1 from assignments where id = 'HW-01'")) {
  run('insert into assignments values (?,?,?,?,?,?,?,?)', 'HW-01', 'Graph Fundamentals', 'Practice matching patterns, filtering, and returning graph data.',
    'Use the Social Network dataset. Return only the requested properties and preserve ordering when specified.', '2026-12-01', '2026-12-18', 'Open', nowIso());
  const qs = [
    ['Q1', 'Find direct friends', 'Return the names of people who are direct friends of Maya.', 2, 'MATCH (m:Person {name: "Maya"})-[:FRIEND]->(f:Person)\nRETURN f.name AS name\nORDER BY name', '[{"name":"Anya"},{"name":"Ben"},{"name":"Kai"}]', 'MATCH, RETURN, ORDER BY'],
    ['Q2', 'Filter by age', 'Find people older than 25 and return their name and age.', 2, 'MATCH (p:Person)\nWHERE p.age > 25\nRETURN p.name AS name, p.age AS age\nORDER BY age DESC', '[{"name":"Maya","age":29},{"name":"Kai","age":27}]', 'WHERE'],
    ['Q3', 'Count connections', 'Count each person’s outgoing friendships.', 3, 'MATCH (p:Person)-[:FRIEND]->(f)\nRETURN p.name AS name, count(f) AS friends\nORDER BY name', '[{"name":"Anya","friends":2},{"name":"Ben","friends":1},{"name":"Maya","friends":3}]', 'COUNT'],
    ['Q4', 'Include people with no friends', 'Return every person and their friend count, including people with no friendships.', 3, 'MATCH (p:Person)\nOPTIONAL MATCH (p)-[:FRIEND]->(f)\nRETURN p.name AS name, count(f) AS friends\nORDER BY name', '[{"name":"Anya","friends":2},{"name":"Ben","friends":1},{"name":"Kai","friends":0},{"name":"Lee","friends":0},{"name":"Maya","friends":3}]', 'OPTIONAL MATCH, COUNT'],
  ];
  qs.forEach(([id, title, desc, pts, ref, exp, ops], i) =>
    run(`insert into questions (assignment_id, id, position, title, description, points, dataset_id, reference_query, expected, operators)
         values (?,?,?,?,?,?,?,?,?,?)`, 'HW-01', id as string, i + 1, title as string, desc as string, pts as number, 'ds-social', ref as string, exp as string, ops as string));
}
console.log('Seeded. TA users synced from TA_USERS.');
