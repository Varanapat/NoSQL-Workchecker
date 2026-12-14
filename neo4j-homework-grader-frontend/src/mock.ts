import type { Assignment, Dataset, Student, Submission } from './types';

export const students: Student[] = Array.from({ length: 30 }, (_, i) => ({
  id: `660${String(i + 1).padStart(3, '0')}`,
  name: ['Nicha S.','Kawin P.','Pimchanok T.','Thanawat K.','Ploydao R.','Napat C.'][i % 6] + (i > 5 ? ` ${Math.floor(i / 6) + 1}` : ''),
  email: `student${String(i + 1).padStart(2, '0')}@university.ac.th`,
}));

export const datasets: Dataset[] = [
  { id: 'ds-social', name: 'Social Network', description: 'People, friendships, and shared interests.', graphType: 'Social graph', nodes: 124, relationships: 386, updated: 'Dec 8, 2026' },
  { id: 'ds-courses', name: 'Course Registration', description: 'Students, courses, and enrollment records.', graphType: 'Academic graph', nodes: 96, relationships: 214, updated: 'Dec 5, 2026' },
  { id: 'ds-movies', name: 'Movie Graph', description: 'Movies, actors, directors, and genres.', graphType: 'Knowledge graph', nodes: 188, relationships: 492, updated: 'Nov 28, 2026' },
];

const q = (id: string, title: string, description: string, points: number, datasetId: string, query: string, expected: string, operators = '', hidden = '', criteria = 'Result: 100%') => ({ id, title, description, points, datasetId, query, expected, operators, hidden, criteria });
export const assignments: Assignment[] = [
  { id: 'HW-01', title: 'Graph Fundamentals', description: 'Practice matching patterns, filtering, and returning graph data.', instructions: 'Use the Social Network dataset. Return only the requested properties and preserve ordering when specified.', opens: '2026-12-01', deadline: '2026-12-18', status: 'Open', questions: [
    q('Q1','Find direct friends','Return the names of people who are direct friends of Maya.',2,'ds-social','MATCH (m:Person {name: "Maya"})-[:FRIEND]->(friend:Person)\nRETURN friend.name AS name\nORDER BY name','[{"name":"Anya"},{"name":"Ben"},{"name":"Kai"}]','MATCH, RETURN, ORDER BY'),
    q('Q2','Filter by age','Find people older than 25 and return their name and age.',2,'ds-social','MATCH (p:Person)\nWHERE p.age > 25\nRETURN p.name AS name, p.age AS age\nORDER BY age DESC','[{"name":"Maya","age":29},{"name":"Kai","age":27}]','WHERE'),
    q('Q3','Count connections','Count each person’s outgoing friendships.',3,'ds-social','MATCH (p:Person)-[:FRIEND]->(friend)\nRETURN p.name AS name, count(friend) AS friends\nORDER BY name','[{"name":"Anya","friends":2},{"name":"Ben","friends":1},{"name":"Maya","friends":3}]','COUNT'),
    q('Q4','Include people with no friends','Return every person and their friend count, including people with no friendships.',3,'ds-social','MATCH (p:Person)\nOPTIONAL MATCH (p)-[:FRIEND]->(friend)\nRETURN p.name AS name, count(friend) AS friends\nORDER BY name','[{"name":"Lee","friends":0}]','OPTIONAL MATCH, COUNT','No outgoing friendship'),
  ] },
  { id: 'HW-02', title: 'Cypher Aggregations', description: 'Use WITH and aggregation to summarize connected data.', instructions: 'Use the Course Registration dataset. Keep one row per student.', opens: '2026-12-05', deadline: '2026-12-22', status: 'Open', questions: [
    q('Q1','Courses per student','Count the courses each student is enrolled in.',3,'ds-courses','MATCH (s:Student)-[:ENROLLED_IN]->(c:Course)\nRETURN s.studentId AS studentId, count(c) AS courseCount\nORDER BY studentId','[{"studentId":"S01","courseCount":2},{"studentId":"S02","courseCount":1}]','COUNT'),
    q('Q2','Average course size','Return each course and its number of enrolled students.',3,'ds-courses','MATCH (c:Course)<-[:ENROLLED_IN]-(s:Student)\nRETURN c.code AS course, count(s) AS enrollment\nORDER BY enrollment DESC','[{"course":"DB101","enrollment":12}]','COUNT, ORDER BY'),
    q('Q3','Filter grouped results','Find courses with at least 5 enrolled students.',4,'ds-courses','MATCH (c:Course)<-[:ENROLLED_IN]-(s:Student)\nWITH c, count(s) AS enrollment\nWHERE enrollment >= 5\nRETURN c.code AS course, enrollment\nORDER BY enrollment DESC','[{"course":"DB101","enrollment":12}]','WITH, WHERE, COUNT'),
  ] },
  { id: 'HW-03', title: 'Movie Connections', description: 'Explore paths and relationships in a movie knowledge graph.', instructions: 'Use the Movie Graph dataset. Return movie titles and actor names.', opens: '2026-12-10', deadline: '2027-01-08', status: 'Draft', questions: [
    q('Q1','Actors in a movie','Find the actors who acted in The Matrix.',3,'ds-movies','MATCH (a:Person)-[:ACTED_IN]->(m:Movie {title: "The Matrix"})\nRETURN a.name AS actor\nORDER BY actor','[{"actor":"Carrie-Anne Moss"},{"actor":"Keanu Reeves"}]','MATCH'),
    q('Q2','Collaborators','Find actors who have worked with Keanu Reeves.',4,'ds-movies','MATCH (k:Person {name: "Keanu Reeves"})-[:ACTED_IN]->(m:Movie)<-[:ACTED_IN]-(co:Person)\nWHERE co <> k\nRETURN DISTINCT co.name AS collaborator','[{"collaborator":"Carrie-Anne Moss"}]','MATCH, WHERE, DISTINCT'),
  ] },
];

const sampleQueries = [
  'MATCH (m:Person {name: "Maya"})-[:FRIEND]->(friend:Person) RETURN friend.name AS name ORDER BY name',
  'MATCH (p:Person) WHERE p.age > 25 RETURN p.name AS name, p.age AS age ORDER BY age DESC',
  'MATCH (p:Person)-[:FRIEND]->(friend) RETURN p.name AS name, count(friend) AS friends ORDER BY name',
  'MATCH (p:Person) OPTIONAL MATCH (p)-[:FRIEND]->(friend) RETURN p.name AS name, count(friend) AS friends ORDER BY name',
];
export const submissions: Submission[] = students.flatMap((s, i) => {
  const count = i % 5 === 0 ? 2 : i % 4 === 0 ? 3 : 4;
  return Array.from({ length: count }, (_, j) => {
    const grade: Submission['grade'] = (i + j) % 11 === 0 ? 'Needs Review' : (i * 3 + j) % 7 === 0 ? 'Incorrect' : 'Correct';
    return { id: `sub-${i + 1}-${j + 1}`, studentId: s.id, assignmentId: 'HW-01', questionId: `Q${j + 1}`, query: sampleQueries[j % sampleQueries.length], submittedAt: `2026-12-${String(8 + (i % 4)).padStart(2, '0')} ${String(9 + (i % 8)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`, attempt: 1 + (i % 3 === 0 ? 1 : 0), grade, score: grade === 'Correct' ? [2,2,3,3][j] : grade === 'Incorrect' ? 0 : 0, feedback: grade === 'Correct' ? 'Query executed successfully. Expected result matched.' : grade === 'Incorrect' ? 'Returned columns did not match the expected output.' : 'Result matched the visible dataset. TA review recommended.', verify: i % 6 === 0 ? 'Verified' : i % 5 === 0 ? 'Needs Explanation' : 'Pending', attendance: i % 4 === 0 ? 'Present' : 'Not Checked' };
  });
});
