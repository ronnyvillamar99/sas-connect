# 🧩 Ejemplos de integración

Aplicaciones de muestra listas para ejecutar. Todas asumen que **SAS Platform**
corre en `:4000` con datos sembrados (`npm run seed:demo` en `sas-platform`).

| Ejemplo | Lenguaje | Stack | Puerto | Usa |
|---|---|---|---|---|
| [`express-app/`](express-app/) | JavaScript | Express | 3000 | SDK directo (`sas-connect`) |
| [`plain-node/`](plain-node/) | JavaScript | `http` puro (cero deps) | 3001 | **Agente** local `:4500` |
| [`python-flask/`](python-flask/) | Python | Flask | 5000 | SDK directo + webhooks |
| [`python-fastapi/`](python-fastapi/) | Python | FastAPI | 8000 | **Agente** local + webhooks |

## Correr

```bash
# 0. Plataforma con datos (terminal 1)
cd ../../sas-platform && npm install && npm run seed:demo && npm run dev

# 1. Agente (terminal 2) — para plain-node y fastapi
cd ../../agent && npm install && cp .env.example .env
#    pega tu SAS_API_KEY del panel y:
npm run dev

# 2. El ejemplo que elijas (terminal 3)
cd express-app && npm install && npm start
# cd plain-node && npm start
# cd python-flask && pip install -r requirements.txt ../../sdks/python && python app.py
# cd python-fastapi && pip install -r requirements.txt ../../sdks/python && uvicorn app:app --port 8000
```

## Probar

```bash
# Cliente activo (RUC demo de seed: Comercial Andes)
curl -i http://localhost:3000/api/reports -H "x-client-id: 1792145876001"

# Cliente inexistente → 402/404 según ejemplo
curl -i http://localhost:3000/api/reports -H "x-client-id: 0000000000000"
```
