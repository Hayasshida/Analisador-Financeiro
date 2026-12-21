# Analisador Financeiro

Aplicação desktop local para controle financeiro pessoal com importação de extratos OFX, atribuição de lançamentos a pessoas, acompanhamento de metas e painel analítico.

## Language

**Usuário**:
Indivíduo autenticado localmente com login e senha que possui um conjunto isolado de dados financeiros na aplicação.
_Avoid_: Conta, conta do usuário, perfil de acesso

**Conta Bancária**:
Conta financeira vinculada a um **Usuário** que agrupa **Lançamentos** e recebe importações de extratos OFX.
_Avoid_: Conta, banco, carteira

**Pessoa**:
Indivíduo cadastrado por um **Usuário** ao qual um **Lançamento** pode ser atribuído individualmente para acompanhar gastos e entradas por pessoa.
_Avoid_: Responsável, pagador, contato, beneficiário

**Categoria**:
Classificação opcional atribuída a um **Lançamento** para agrupar movimentações em análises e metas.
_Avoid_: Tag, rótulo, tipo

**Lançamento**:
Movimentação financeira de entrada ou saída pertencente a uma **Conta Bancária**, criada por importação OFX ou registro manual, com associação opcional a uma **Pessoa** e a uma **Categoria**.
_Avoid_: Transação, gasto, despesa, registro

**Mês Financeiro**:
Período mensal de apuração calculado a partir do dia de início configurado pelo **Usuário** (padrão dia 1).
_Avoid_: Ciclo, competência, mês calendário

**Importação OFX**:
Leitura de um arquivo OFX (1.x ou 2.x) direcionada a uma **Conta Bancária**, que detecta novos **Lançamentos**, ignora duplicados e oferece pré-visualização antes de gravar.
_Avoid_: Upload de extrato, carga

**Meta**:
Objetivo financeiro definido pelo **Usuário**, classificado como **Limite de Gasto Mensal** ou **Objetivo de Economia**.
_Avoid_: Alvo, orçamento (use **Limite de Gasto Mensal**)

**Limite de Gasto Mensal**:
Tipo de **Meta** que fixa um teto de despesas em um **Mês Financeiro** (geral ou filtrado por **Categoria** e/ou **Pessoa**), apurado automaticamente pelos **Lançamentos**.
_Avoid_: Teto, budget

**Objetivo de Economia**:
Tipo de **Meta** com valor-alvo acumulado e prazo opcional, acompanhado por **Aportes**.
_Avoid_: Caixinha, cofrinho, poupança

**Aporte**:
Registro manual de valor destinado a um **Objetivo de Economia**, independente do saldo das **Contas Bancárias**.
_Avoid_: Depósito, transferência

