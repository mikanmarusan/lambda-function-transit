---
id: 0000
title: sdlc 導入前からあるテストを覆せるようにする基準の意図
type: docs
plan-approval: false
---

## 目的

sdlc を導入する前からあるテストを、後の意図が覆せるようにします。

sdlc の `intent.ts` は、`## 覆す受け入れ条件` の各行が既定ブランチ上にある意図の受け入れ条件を指しているときだけ、その行を受け入れます。導入前からあるテストにはそれを受け入れ条件にした意図がないため、既存のテストを覆す行は指し先の意図が見つからず `intent.ts` に拒まれます。覆す行を書かずに既存のテストを変えると、`/sdlc:run` の差分の検査が人の判断待ちで止めます。この基準の意図は、既存のテストファイルを 1 ファイルずつ受け入れ条件として並べ、覆す行の指し先になります。

後の意図が既存のテストを変えるときは、`## 覆す受け入れ条件` に、そのテストファイルを確かめている条件を、意図の ID `0000` と条件の ID（`AC-1` など）を並べた形で書きます。一度覆された条件をさらに覆すときは、`0000` ではなく、それを覆した意図の条件を指します。条件をファイルごとに分けているのは、1 つのテストを覆しても、ほかのテストの条件がそのまま残るようにするためです。既存のテストファイルには `0000 AC-<番号>` の目印がないため、どの条件を覆すかは、各条件に書いたテストファイルのパスから人が選びます。

この意図は記録のためだけのものです。integration branch も final PR も持たないので、`/sdlc:run` が拾うことはありません。

## やらないこと

- テストやテスト対象のコードを変えること
- この意図を `/sdlc:run` で進めること
- 導入前のテストを sdlc が直接扱えるようにするプラグイン側の対応（ai-native-sdlc 側の課題です）

## 受け入れ条件

- AC-1: backend handler の単体テスト `tests/handler.test.mjs` が通る — 確認: `node --test tests/handler.test.mjs` → 期待: 終了コード 0
- AC-2: 経路パーサの単体テスト `tests/parse.test.mjs` が通る — 確認: `node --test tests/parse.test.mjs` → 期待: 終了コード 0
- AC-3: 開発用サーバの単体テスト `tests/dev-server.test.mjs` が通る — 確認: `node --test tests/dev-server.test.mjs` → 期待: 終了コード 0
- AC-4: 実際の Jorudan を呼ぶ（ネットワークが必要な）backend の E2E テスト `tests/e2e.test.mjs` が通る — 確認: `node --test tests/e2e.test.mjs` → 期待: 終了コード 0
- AC-5: App コンポーネントのテスト `frontend/tests/App.test.tsx` が通る — 確認: `npm --prefix frontend test -- tests/App.test.tsx` → 期待: 終了コード 0
- AC-6: RouteDetail コンポーネントのテスト `frontend/tests/RouteDetail.test.tsx` が通る — 確認: `npm --prefix frontend test -- tests/RouteDetail.test.tsx` → 期待: 終了コード 0
- AC-7: StatusIndicator コンポーネントのテスト `frontend/tests/StatusIndicator.test.tsx` が通る — 確認: `npm --prefix frontend test -- tests/StatusIndicator.test.tsx` → 期待: 終了コード 0
- AC-8: TransitCard コンポーネントのテスト `frontend/tests/TransitCard.test.tsx` が通る — 確認: `npm --prefix frontend test -- tests/TransitCard.test.tsx` → 期待: 終了コード 0
- AC-9: デザイントークンのテスト `frontend/tests/design-tokens.test.ts` が通る — 確認: `npm --prefix frontend test -- tests/design-tokens.test.ts` → 期待: 終了コード 0
- AC-10: 構造化経路データの検証と useTransit の構造化フィールドのテスト `frontend/tests/structured-transit.test.ts` が通る — 確認: `npm --prefix frontend test -- tests/structured-transit.test.ts` → 期待: 終了コード 0
- AC-11: 時刻ヘルパーのテスト `frontend/tests/time.test.ts` が通る — 確認: `npm --prefix frontend test -- tests/time.test.ts` → 期待: 終了コード 0
- AC-12: 旧 `routes` 形式の廃止（旧ヘルパーが export されないこと、`origins` を欠く旧形式の応答を `useTransit` が拒否すること）のテスト `frontend/tests/transit.test.ts` が通る — 確認: `npm --prefix frontend test -- tests/transit.test.ts` → 期待: 終了コード 0
- AC-13: 共有時計フックのテスト `frontend/tests/useNow.test.ts` が通る — 確認: `npm --prefix frontend test -- tests/useNow.test.ts` → 期待: 終了コード 0
- AC-14: テストの初期設定 `frontend/tests/setup.ts` を読み込んだうえで、frontend の単体テスト全体が通る（`setup.ts` を覆すときだけこの条件を指し、個々のテストファイルは AC-5 から AC-13 を指す） — 確認: `npm --prefix frontend test` → 期待: 終了コード 0
- AC-15: manual: Playwright の E2E テスト `frontend/tests/e2e/transit.spec.ts` が、`npm --prefix frontend run test:e2e` を実行して通る
