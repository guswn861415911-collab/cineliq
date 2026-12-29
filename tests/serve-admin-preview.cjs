const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const root = path.resolve(__dirname,'..');
const mime = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.mp4':'video/mp4'};
const server = http.createServer(async (request,response) => {
  try {
    let pathname = decodeURIComponent(new URL(request.url,'http://localhost').pathname);
    if(pathname === '/') pathname = '/index.html';
    const file = path.resolve(root,'.'+pathname);
    if(!file.startsWith(root+path.sep) || pathname.includes('/.')) throw Error('Invalid path');
    let data;
    if(pathname === '/media-cloud.js') data = Buffer.concat([
      await fs.readFile(path.join(root,'tests/fixtures/member-cloud.js')),
      Buffer.from('\n'),await fs.readFile(path.join(root,'tests/fixtures/analytics-cloud.js')),
    ]);
    else data = await fs.readFile(file);
    response.setHeader('Content-Type',mime[path.extname(pathname)] || 'application/octet-stream');
    response.setHeader('Cache-Control','no-store');
    response.end(data);
  } catch {response.statusCode=404;response.end('Not found');}
});
server.listen(8877,'127.0.0.1',()=>console.log('Mock-only preview: http://127.0.0.1:8877/admin-dashboard.html'));
