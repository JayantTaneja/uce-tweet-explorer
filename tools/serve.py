"""Serve the web version on this computer only, at http://localhost:8770/site/

It behaves like GitHub Pages: a sub-folder, no special headers, partial downloads allowed. Add ?local to the
address to take the model files from this computer (huggingface/) rather than Hugging Face.
"""
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = {'site': ROOT / 'site', 'model': ROOT / 'huggingface', 'check': ROOT / 'tools/check', 'answers': ROOT / '.cache/check'}


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm'}

    def translate_path(self, path):
        path = path.split('?')[0].replace('/site/model/', '/model/', 1)
        first, _, rest = path.lstrip('/').partition('/')
        self.directory = str(FOLDERS.get(first, ROOT / 'tools/nothing-here'))
        return super().translate_path('/' + rest)

    def do_GET(self):
        if self.path == '/':
            self.send_response(302)
            self.send_header('Location', '/site/')
            self.send_header('Content-Length', '0')
            return self.end_headers()
        path, wanted = Path(self.translate_path(self.path)), re.fullmatch(r'bytes=(\d+)-(\d+)', self.headers.get('Range', ''))
        if not wanted or not path.is_file():
            return super().do_GET()
        start, end = int(wanted[1]), min(int(wanted[2]), path.stat().st_size - 1)
        self.send_response(206)
        self.send_header('Content-Type', 'application/octet-stream')
        self.send_header('Content-Range', f'bytes {start}-{end}/{path.stat().st_size}')
        self.send_header('Content-Length', str(end - start + 1))
        self.end_headers()
        with open(path, 'rb') as f:
            f.seek(start)
            self.wfile.write(f.read(end - start + 1))

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *args):
        pass


port = int(sys.argv[1]) if len(sys.argv) > 1 else 8770
ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()
