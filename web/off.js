// Produtos industrializados: consulta ao Open Food Facts. Só o código ou o texto buscado sai do aparelho.
import { parseProduct } from './logic.js';

const PRODUCT = 'https://world.openfoodfacts.org/api/v2/product/';
const SEARCH = 'https://search.openfoodfacts.org/search';
const FIELDS = 'code,product_name,product_name_pt,brands,nutriments,serving_quantity,serving_quantity_unit,product_quantity,product_quantity_unit';

async function get(url, missing) {
  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(15000), credentials: 'omit' });
  } catch {
    throw new Error(navigator.onLine ? 'O Open Food Facts não respondeu. Tente de novo em instantes.' : 'Sem internet. Produtos novos só podem ser consultados com conexão.');
  }
  if (response.status === 404 && missing) return null;
  if (response.status === 429 || response.status === 503) throw new Error('O Open Food Facts está limitando as consultas. Espere um minuto e tente de novo.');
  if (!response.ok) throw new Error(`O Open Food Facts respondeu com erro ${response.status}.`);
  return response.json().catch(() => { throw new Error('O Open Food Facts devolveu uma resposta inválida.'); });
}

// Devolve o alimento ou null quando o produto não está cadastrado lá.
export async function productByCode(code) {
  const data = await get(`${PRODUCT}${code}.json?${new URLSearchParams({ fields: FIELDS, app_name: 'fitNutri' })}`, true);
  return data?.status && data.product ? parseProduct({ ...data.product, code }) : null;
}

export async function productsByName(text) {
  // Só letras e números: o serviço trata outros sinais como comandos de busca.
  const terms = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!terms) return [];
  const data = await get(`${SEARCH}?${new URLSearchParams({ q: `${terms} countries:"en:brazil"`, langs: 'pt', page_size: 20, fields: FIELDS })}`);
  return (data.hits ?? []).map(parseProduct).filter(Boolean);
}
