# Card Maker

A importação passa por `src/guided/openFile.ts`. Para uma mudança no modelo ou na exportação, compare a interface e a API de `src/project/browserApi.ts` usando o mesmo projeto.

Com as dependências de `npm ci`, rode `npm run lint`, `npm test` e `npm run build`. Os testes de navegador usam `npm run test:e2e` e a configuração de `playwright.config.ts`.

**Alcance e reversão** — o mesmo modelo alimenta a prévia, o PNG avulso e o lote. Use duas cartas com nomes e imagens distintos. Abra o ZIP e confira a ordem e o conteúdo de cada imagem. Para investigar incompatibilidade com um projeto salvo, reabra uma cópia do original na versão anterior. Arquivos exportados precisam ser gerados de novo.
