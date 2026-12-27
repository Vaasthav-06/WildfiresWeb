# Browser tests

They open the **production build** in Microsoft Edge and use the real backend code with stand-ins for NASA, Copernicus,
Open-Meteo and GitHub (`backend/tests/mock_server.py`). The numbers they see are test values.

1. Throwaway database (Docker): `docker run -d --name wf_testdb -e POSTGRES_PASSWORD=test -e POSTGRES_DB=wildfire_test -p 127.0.0.1:55432:5432 postgis/postgis:18-3.6`
2. From `WILDFIRE_WEB`: set `TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/wildfire_test`, then run
   `venv\Scripts\python.exe -B backend/tests/seed_test_db.py` and `venv\Scripts\python.exe -B backend/tests/mock_server.py --port 8000`
3. From `frontend`: `$env:NEXT_PUBLIC_API_URL="http://127.0.0.1:8000"; npm run build`, copy `public` and `.next/static` into `.next/standalone`,
   then `node .next/standalone/server.js`
4. `npm run test:e2e`
