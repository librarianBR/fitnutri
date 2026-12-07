#!/usr/bin/env python3
"""Gera web/taco.json a partir da planilha original da TACO e das medidas caseiras da POF/IBGE.

Regras da TACO (legenda da planilha):
  Tr  traço           -> 0
  NA  não aplicável   -> 0
  *   em reavaliação  -> null (dado ausente)
  ''  não solicitado  -> null (dado ausente)
"""
import csv
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / 'dados'

# id no app -> coluna na aba de composição. A gordura saturada vem da aba de ácidos graxos.
COLUNAS = {
    'kcal': 3, 'protein': 5, 'carb': 8, 'fat': 6, 'fiber': 9, 'satfat': None, 'sodium': 17, 'chol': 7,
    'calcium': 11, 'iron': 16, 'potassium': 18, 'magnesium': 12, 'zinc': 20, 'vitc': 28,
}

NA = 'NAO SE APLICA'
COZ = 'CROZIDO(A)'  # Grafia da própria tabela.
CRU = 'CRU(A)'
# Ligação manual: (alimentos da TACO, código da POF, preparo, medidas aproveitadas).
MEDIDAS = [
    ([3, 5], '6300101', NA, ['COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR', 'ESCUMADEIRA']),
    ([1], '6300201', NA, ['COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR', 'ESCUMADEIRA']),
    ([561, 563, 565, 567, 569, 571, 573], '6303102', NA, ['CONCHA', 'COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR']),
    ([577], '6302901', NA, ['CONCHA', 'COLHER DE SOPA']),
    ([91], '6400101', COZ, ['COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR']),
    ([88], '6400401', COZ, ['COLHER DE SOPA', 'FATIA']),
    ([129], '6400601', COZ, ['PEDACO', 'COLHER DE SOPA']),
    ([110], '6401201', CRU, ['COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR']),
    ([109], '6401201', COZ, ['COLHER DE SOPA', 'UNIDADE']),
    ([7], '6500401', NA, ['COLHER DE SOPA', 'COLHER DE SOBREMESA']),
    ([121, 122], '6501401', NA, ['COLHER DE SOPA', 'COLHER DE SOBREMESA']),
    ([588], '6600801', NA, ['UNIDADE', 'PUNHADO']),
    ([589], '6600701', NA, ['UNIDADE']),
    ([77, 78, 79, 80], '6700101', NA, ['FOLHA']),
    ([115], '6700501', CRU, ['FOLHA', 'COLHER DE SOPA']),
    ([116], '6700501', COZ, ['COLHER DE SOPA', 'COLHER DE ARROZ/SERVIR']),
    ([118], '6700601', COZ, ['RAMO', 'COLHER DE SOPA']),
    ([100], '6701704', COZ, ['RAMO', 'COLHER DE SOPA']),
    ([157], '6705101', NA, ['FATIA', 'UNIDADE']),
    ([178, 179, 180, 182], '6801101', CRU, ['UNIDADE', 'UNIDADE PEQUENA']),
    ([208, 212, 214, 216], '6801801', NA, ['UNIDADE']),
    ([251], '6802201', NA, ['UNIDADE', 'GOMO']),
    ([164], '6802601', NA, ['FATIA']),
    ([163], '6802701', NA, ['COLHER DE SOPA', 'METADE']),
    ([221, 222], '6803001', NA, ['UNIDADE', 'UNIDADE PEQUENA']),
    ([225], '6803101', NA, ['FATIA']),
    ([226], '6803101', NA, ['METADE']),
    ([228, 229, 231], '6803201', NA, ['UNIDADE', 'FATIA']),
    ([235], '6803401', NA, ['FATIA']),
    ([236], '6803501', NA, ['FATIA']),
    ([242, 243], '6803601', NA, ['UNIDADE']),
    ([256, 257], '6803901', NA, ['UNIDADE', 'CACHO']),
    ([239], '6805201', NA, ['UNIDADE']),
    ([507], '6901602', NA, ['COLHER DE SOPA', 'COLHER DE CHA']),
    ([492, 494], '6906602', NA, ['COLHER DE CHA', 'COLHER DE SOPA']),
    ([408, 410], '7800401', COZ, ['FILE', 'COLHER DE SOPA']),
    ([488], '7803301', COZ, ['UNIDADE']),
    ([489], '7803301', CRU, ['UNIDADE']),
    ([490], '7803301', 'FRITO(A)', ['UNIDADE']),
    ([459], '7900601', NA, ['COLHER DE SOPA']),
    ([456], '7900710', NA, ['COLHER DE SOPA']),
    ([447], '7901001', NA, ['COLHER DE SOPA']),
    ([448], '7901204', NA, ['POTE', 'COPO AMERICANO']),
    ([449], '7901203', NA, ['POTE', 'COPO AMERICANO']),
    ([261, 262], '7901501', NA, ['PONTA DE FACA', 'COLHER DE CHA']),
    ([467], '7901701', NA, ['FATIA']),
    ([468], '7902901', NA, ['COLHER DE SOPA', 'PONTA DE FACA']),
    ([53], '8000105', NA, ['UNIDADE']),
    ([48, 50, 51], '8000501', NA, ['FATIA']),
    ([52], '8001401', NA, ['FATIA']),
    ([140], '8000801', NA, ['UNIDADE']),
    ([438, 439], '8102901', NA, ['FATIA']),
    ([474], '8300101', NA, ['COPO AMERICANO', 'COPO GRANDE']),
]
ROTULOS = {
    'COLHER DE ARROZ/SERVIR': 'colher de servir', 'COLHER DE CHA': 'colher de chá', 'FILE': 'filé', 'PEDACO': 'pedaço',
}

# Nomes do dia a dia que não aparecem na descrição da TACO.
APELIDOS = {
    'branco': [3, 4, 5, 6],
    'aipim macaxeira': [129, 130, 131, 132],
    'mandioquinha': [86, 87],
    'pao de sal cacetinho': [53],
    'mussarela mucarela': [463],
    'mexerica bergamota': [251],
    'castanha do para': [589],
    'carne moida': [326, 327],
    'caturra': [179],
}


def numero(texto):
    texto = texto.strip()
    if texto in ('Tr', 'NA'):
        return 0
    if texto in ('', '*'):
        return None
    valor = float(texto.lstrip(',').replace(',', '.'))
    # O carboidrato é calculado por diferença e pode sair levemente negativo.
    return max(0, float(f'{valor:.4g}'))


def linhas(nome):
    with open(DADOS / nome, encoding='utf-8', newline='') as f:
        yield from csv.reader(f)


def gerar():
    saturada = {int(r[0]): numero(r[2]) for r in linhas('taco_acidos_graxos_original.csv') if r[0].strip().isdigit()}
    categorias, alimentos = [], []
    for r in linhas('taco_composicao_original.csv'):
        codigo = r[0].strip()
        if codigo == 'Legenda':
            break
        if not codigo.isdigit():
            if codigo and not any(c.strip() for c in r[1:]):
                categorias.append(re.sub(r'\s+', ' ', codigo))
            continue
        n = int(codigo)
        nome = re.sub(r'\s+', ' ', r[1]).strip()
        if n in (472, 474):
            nome = re.sub(r' ?[12¹²]$', '', nome)  # Chamada de nota de rodapé.
        valores = [saturada.get(n) if col is None else numero(r[col]) for col in COLUNAS.values()]
        if valores[3] == 0:
            valores[5] = 0  # Sem gordura não há gordura saturada.
        alimentos.append([n, nome, len(categorias) - 1, valores])

    pof = {}
    with open(DADOS / 'pof_medidas_caseiras.csv', encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            pof[r['codigo_alimento'], r['descricao_preparacao'], r['descricao_medida']] = float(r['quantidade_g'])
    medidas = {}
    for ids, codigo, preparo, nomes in MEDIDAS:
        for nome in nomes:
            gramas = pof[codigo, preparo, nome]  # KeyError aqui indica erro na ligação manual.
            for n in ids:
                medidas.setdefault(n, []).append([ROTULOS.get(nome, nome.lower()), gramas])

    apelidos = {}
    for texto, ids in APELIDOS.items():
        for n in ids:
            apelidos[n] = f'{apelidos.get(n, "")} {texto}'.strip()

    return {
        'source': 'TACO, 4ª edição (NEPA/UNICAMP, 2011). Medidas caseiras: POF 2008-2009 (IBGE).',
        'nutrients': list(COLUNAS), 'categories': categorias, 'foods': alimentos,
        'measures': medidas, 'aliases': apelidos,
    }


if __name__ == '__main__':
    base = gerar()
    assert len(base['foods']) == 597, len(base['foods'])
    destino = RAIZ / 'web' / 'taco.json'
    destino.write_text(json.dumps(base, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f"{len(base['foods'])} alimentos, {len(base['categories'])} categorias, "
          f"{len(base['measures'])} com medida caseira, {destino.stat().st_size // 1024} KB")
