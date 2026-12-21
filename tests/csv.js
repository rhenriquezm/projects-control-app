// Lector de CSV de accesos (módulo del navegador evaluado sin cargarlo como ESM).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'csv.js'), 'utf8').replace(/^export /gm, '');
const { parseCsv, parseAccessCsv } = new Function(src + '\nreturn { parseCsv, parseAccessCsv };')();
const T = ['ssh', 'ftp', 'otro'];

// Formato RFC 4180
assert.deepStrictEqual(parseCsv('a,b\n1,2'), [['a', 'b'], ['1', '2']]);
assert.deepStrictEqual(parseCsv('a,b\r\n"x, y","di ""hola"""\r\n'), [['a', 'b'], ['x, y', 'di "hola"']]);
assert.deepStrictEqual(parseCsv('a,b\n"línea 1\nlínea 2",z'), [['a', 'b'], ['línea 1\nlínea 2', 'z']], 'salto de línea dentro de comillas');
assert.deepStrictEqual(parseCsv('\uFEFFa;b\n1;2'), [['a', 'b'], ['1', '2']], 'BOM y punto y coma');
assert.deepStrictEqual(parseCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']], 'tabulación');
assert.deepStrictEqual(parseCsv('a,b\n\n1,2\n\n'), [['a', 'b'], ['1', '2']], 'ignora líneas vacías');

// Bitwarden
const bw = 'folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,0,login,VPS prod,"nota, con coma",,0,ssh://10.0.0.1,root,"p,a""ss",\n,0,login,,,,0,https://panel.test,admin,x1,\n';
let r = parseAccessCsv(bw, T);
assert.strictEqual(r.items.length, 2); assert.strictEqual(r.skipped, 0);
assert.deepStrictEqual(r.items[0], { label: 'VPS prod', host: 'ssh://10.0.0.1', username: 'root', password: 'p,a"ss', notes: 'nota, con coma' });
assert.strictEqual(r.items[1].label, 'https://panel.test', 'sin nombre usa el host');
assert.strictEqual(r.items[0].type, undefined, 'el «type» de Bitwarden (login) no es un tipo de la app');
// Chrome
r = parseAccessCsv('name,url,username,password,note\nGitHub,https://github.com,yo,secreto,hola', T);
assert.deepStrictEqual(r.items, [{ label: 'GitHub', host: 'https://github.com', username: 'yo', password: 'secreto', notes: 'hola' }]);
// KeePass
r = parseAccessCsv('"Account","Login Name","Password","Web Site","Comments"\n"Hosting","u","p","https://h.test","c"', T);
assert.strictEqual(r.items[0].label, 'Hosting'); assert.strictEqual(r.items[0].host, 'https://h.test');
// Genérico con tipo y puerto
r = parseAccessCsv('label,type,host,port,username,password\nServidor,ssh,1.2.3.4,22,root,x\nOtro,inventado,h,,u,p', T);
assert.deepStrictEqual([r.items[0].type, r.items[0].port, r.items[1].type, r.items[1].port], ['ssh', '22', undefined, undefined]);
// Filas sin etiqueta ni host ni usuario se omiten
r = parseAccessCsv('name,url,username,password\n,,,solo-clave\nA,,,x', T);
assert.strictEqual(r.items.length, 1); assert.strictEqual(r.skipped, 1);
// Errores
assert.ok(parseAccessCsv('', T).error); assert.ok(parseAccessCsv('a,b\n1,2', T).error, 'columnas no reconocidas');
assert.ok(parseAccessCsv('name,url\nA,b', T).error, 'sin columna de contraseña');
// Una celda que parece fórmula (=cmd…) no se interpreta: es solo texto que luego se escapa al mostrarse
assert.strictEqual(parseAccessCsv('name,password\n=HYPERLINK("x"),=1+1', T).items[0].password, '=1+1');
console.log('OK: csv');
