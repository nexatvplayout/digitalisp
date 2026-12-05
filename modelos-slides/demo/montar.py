# Monta as artes das CENAS da demonstração do parceiro (server/parceiros-cenas.js): as artes antigas (001 a 100) têm os quadros
# vazios da logomarca e da faixa; aqui cada uma recebe a logomarca inventada do negócio da cena (logos/, geradas no OpenArt) e,
# na faixa, o nome com o endereço e o horário (fictícios). Saída: modelos-slides/demo/<id>.jpg (1920x1080).
# Uso: python -I modelos-slides/demo/montar.py
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
MODELOS = {m['id']: m for m in json.load(open(os.path.join(RAIZ, 'modelos.json'), encoding='utf-8'))}
FONTE = next(f for f in ['C:/Windows/Fonts/segoeuib.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'] if os.path.exists(f))

# negócio -> (logomarca, texto da faixa, artes)
NEGOCIOS = {
    'padaria': ('Pão Dourado', 'Rua das Flores, 120 · Centro · Todos os dias, das 6h às 21h', ['015', '016', '017']),
    'clinica': ('Clínica Vida Plena', 'Av. Brasil, 1500 · sala 204 · Segunda a sexta, das 7h às 19h', ['001', '002']),
    'farmacia': ('Farmácia Bem Estar', 'Praça da Matriz, 45 · Aberta 24 horas · Entrega grátis no bairro', ['026', '027', '028']),
    'mercadinho': ('Mercado Bom Preço', 'Rua do Comércio, 300 · Segunda a sábado, das 7h às 22h', ['029', '030', '031', '032', '033']),
    'restaurante': ('Sabor da Casa', 'Rua Sete de Setembro, 88 · Almoço das 11h às 15h', ['018', '019', '020']),
    'lanchonete': ('Point do Lanche', 'Av. Central, 742 · Delivery até a meia-noite', ['009', '010']),
    'academia': ('Força Total Academia', 'Rua dos Esportes, 50 · Segunda a sábado, das 5h às 23h', ['023', '024', '025']),
    'pet': ('Pet Amigo', 'Rua das Palmeiras, 210 · Banho e tosa com hora marcada', ['034', '035']),
    'salao': ('Studio Bela', 'Rua das Acácias, 33 · Terça a sábado, das 9h às 20h', ['036', '037', '038']),
    'odonto': ('Sorriso Perfeito', 'Av. Brasil, 1500 · sala 310 · Atendemos convênios', ['004']),
    'laboratorio': ('LabVida', 'Rua da Saúde, 77 · Coleta das 6h às 11h', ['005']),
    'hospital': ('Hospital Bem Viver', 'Av. Principal, 1000 · Pronto-atendimento 24 horas', ['003']),
    'otica': ('Ótica Visão Clara', 'Rua do Comércio, 145 · Exame de vista grátis', ['039']),
    'imobiliaria': ('Lar Ideal Imóveis', 'Av. Central, 500 · Venda e aluguel', ['047']),
    'provedor': ('Conecta Fibra', 'Loja: Rua da Matriz, 60 · Suporte 24 horas', ['061', '062', '063', '064', '065', '066']),
    'escola': ('Colégio Saber', 'Rua da Escola, 15 · Educação infantil ao ensino médio', ['049', '050', '051']),
    'igreja': ('Comunidade da Graça', 'Rua da Paz, 300 · Cultos domingo, às 18h', ['054', '055', '056']),
    'hotel': ('Hotel Recanto do Mar', 'Av. Beira-Mar, 900 · Recepção 24 horas', ['048']),
    'oficina': ('Auto Center Pistão', 'Rod. Estadual, km 12 · Segunda a sábado, das 8h às 18h', ['044', '045']),
}


def caixa(m, k, W, H):
    b = m[k]
    return int(b['x'] / 100 * W), int(b['y'] / 100 * H), int(b['w'] / 100 * W), int(b['h'] / 100 * H)


def texto_que_cabe(d, txt, w, h):
    t = int(h * 0.42)
    while t > 12:
        f = ImageFont.truetype(FONTE, t)
        x0, y0, x1, y1 = d.textbbox((0, 0), txt, font=f)
        if x1 - x0 <= w * 0.92: return f, (x1 - x0, y1 - y0, y0)
        t -= 2
    f = ImageFont.truetype(FONTE, 12)
    x0, y0, x1, y1 = d.textbbox((0, 0), txt, font=f)
    return f, (x1 - x0, y1 - y0, y0)


feitos = 0
for chave, (nome, faixa, ids) in NEGOCIOS.items():
    logo = Image.open(os.path.join(AQUI, 'logos', f'{chave}.png')).convert('RGB')
    for i in ids:
        m = MODELOS[i]
        im = Image.open(os.path.join(RAIZ, m['arquivo'])).convert('RGB')
        W, H = im.size
        d = ImageDraw.Draw(im)
        # a logomarca no quadro, com margem
        x, y, w, h = caixa(m, 'logo', W, H)
        pad = int(min(w, h) * 0.12)
        lg = logo.copy(); lg.thumbnail((w - 2 * pad, h - 2 * pad), Image.LANCZOS)
        im.paste(lg, (x + (w - lg.width) // 2, y + (h - lg.height) // 2))
        # a faixa: o nome em destaque e o endereço/horário
        x, y, w, h = caixa(m, 'faixa', W, H)
        escura = m.get('faixaEscura')
        cor = (255, 255, 255) if escura else (24, 32, 52)
        linha = f'{nome}  ·  {faixa}'
        f, (tw, th, off) = texto_que_cabe(d, linha, w, h)
        d.text((x + (w - tw) // 2, y + (h - th) // 2 - off), linha, font=f, fill=cor)
        im.save(os.path.join(AQUI, f'{i}.jpg'), quality=88, optimize=True)
        feitos += 1
print('artes montadas:', feitos)
