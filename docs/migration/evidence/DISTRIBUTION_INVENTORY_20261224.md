# Distribuição local e plugin

`npm run build:plugin` regenerou o bundle versionado `plugins/parallax/server/parallax-mcp.cjs`, que estava divergente do código integrado. Uma segunda geração produziu SHA-256 `9f7cebfbc014c3276fe31a52d30284335d1065082704a7d0f4bc66724f24e8ca` idêntico. Os 7 testes de `src/mcp/packaging.test.ts` passaram.

`scripts/distribution_inventory.py` gera um inventário local dos dois lockfiles e hashes dos artefatos explicitamente selecionados. O ensaio gerou 729 entradas de pacotes e 4 artefatos. O teste de hash, origem e rejeição de caminhos externos passou. Exemplo de execução

```powershell
python scripts/distribution_inventory.py --artifact plugins/parallax/server/parallax-mcp.cjs --artifact dist/dz23-runtime/src/index.js --artifact dist/dz23-runtime/src/profile-verifier-cli.js --artifact integrations/provider-bridge/dist/ParallaxProviderBridge.exe --output dist/parallax-distribution-inventory.json
```

O inventário contém dependências dos lockfiles, inclusive de desenvolvimento. Ainda não é um SBOM completo dos componentes efetivamente embarcados, do Electron ou do executável Python. G10 requer complementar a procedência, verificar instalação e rollback em ambiente limpo. O executável Python já existente não foi reconstruído neste bloco. Nenhum pacote foi publicado.

`node scripts/plugin-bundle-inventory.mjs dist/plugin-bundle-inventory.json` verificou em memória a igualdade do bundle com a versão instalada no checkout e extraiu 12 locais de pacotes do grafo real de entradas do esbuild. Exit 0. O inventário se limita ao plugin JavaScript e não substitui a procedência dos outros componentes. O lint passou.

`npm run pack:mcpb` gerou localmente `release/Parallax-0.4.6.mcpb`, exit 0. O validador oficial aceitou o manifesto. A leitura ZIP confirmou CRC válido, presença do manifesto e igualdade byte a byte do servidor com o bundle versionado. Isso não comprova instalação no Claude Desktop ou compatibilidade com uma versão real do cliente.

SHA-256 do MCPB observado neste ensaio `619d84b9a7eaff0f511a71d95b7a090b258f5fa2ede48564c6b30b64f4889f34`. O workflow local passou a verificar o bundle e executar o teste unitário do inventário com a biblioteca padrão Python. O teste passou localmente. Não houve execução remota do workflow.
