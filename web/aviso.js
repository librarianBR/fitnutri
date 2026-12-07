// Aviso de teste de conceito: abre até a pessoa tocar em "Entendi". Mude o número da chave se o texto mudar.
const KEY = 'fitnutri.aviso.v2';
const box = document.getElementById('aviso');

function accepted() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

// O mesmo texto fica sempre disponível dentro do app.
export const noticeCard = () => `<section class="card"><h2>${document.getElementById('aviso-titulo').textContent}</h2>${document.getElementById('aviso-texto').innerHTML}</section>`;

box.addEventListener('cancel', (e) => e.preventDefault());
document.getElementById('aviso-ok').addEventListener('click', () => {
  try { localStorage.setItem(KEY, '1'); } catch { /* Sem armazenamento, o aviso volta na próxima abertura. */ }
  box.close();
});
if (!accepted()) box.showModal();
