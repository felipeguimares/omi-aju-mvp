# AUDIT_MOBILE.md — Fase 5: Mobile

## Status: **N/A**

Não há cliente mobile no repositório. Verificação:

```
$ git ls-files | grep -E '\.(swift|kt|kts|java|m|h|xcodeproj|gradle|plist)$'
(zero matches)
```

```
$ find . -type d \( -name 'ios' -o -name 'android' -o -name '*.xcodeproj' \) 2>/dev/null
(zero results)
```

O `README.md` e `docs/ROADMAP.md` não mencionam cliente mobile no escopo
do MVP. A demo S4 será web (`omi-aju.vercel.app`) renderizada como
responsivo em celular (DoD: "abrir a URL pública num celular alheio em 4G
e demo carregar em ≤ 2s" — `docs/ROADMAP.md:97`).

Itens de auditoria mobile (Keychain/Keystore, certificate pinning,
ATS/NSC, deeplink hijacking, biometria, `isExcludedFromBackup`,
ProGuard/R8) **ficam fora de escopo** desta auditoria.

Quando — e se — um cliente mobile for adicionado em fases futuras, esta
seção deve ser revisitada usando o checklist da §"Fase 5" do prompt
original de auditoria.
