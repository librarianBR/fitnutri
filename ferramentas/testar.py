#!/usr/bin/env python3
"""Roda os testes no Firefox, sem abrir janela e com um perfil temporário (não toca nos seus dados)."""
import functools
import http.server
import queue
import subprocess
import sys
import tempfile
import threading
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
resultados = queue.Queue()


class Servidor(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        resultados.put(self.rfile.read(int(self.headers['Content-Length'])).decode())
        self.send_response(204)
        self.end_headers()

    def log_message(self, *args):
        pass


def main():
    servidor = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Servidor, directory=RAIZ))
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    falhou = False
    for teste in ('logic', 'e2e'):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as perfil:
            url = f'http://127.0.0.1:{servidor.server_port}/tests/{teste}.test.html?report'
            firefox = subprocess.Popen(['firefox', '--headless', '--no-remote', '--profile', perfil, url],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                saida = resultados.get(timeout=100)
            except queue.Empty:
                saida = 'FAIL sem resposta do navegador em 100 s'
            finally:
                firefox.terminate()
                firefox.wait(20)
        print(f'== {teste}\n{saida}\n')
        falhou |= 'FAIL' in saida
    sys.exit(falhou)


if __name__ == '__main__':
    main()
