# 法律依据引用核验覆盖率（scripts/audit-legal-coverage.mjs 生成）

- 生成时间：2026-11-29（重新运行本脚本即覆盖）。
- 扫描范围：src/ 下 46 个 .ts/.json 源码文件（不含法律库数据本身）。
- 接入 C 库之前（B 的 97 条）：verified **23**（60.5%）、stale 0、unresolved 15。
- 接入并去重之后（合并 752 条）：verified **32**（84.2%）、stale 0、unresolved 6。
- 本次新增可核验条文：**9 条**。

## 仍未核验的线索及原因

| 线索 | 结论 | 说明 |
| --- | --- | --- |
| 《仲裁法》第16条 | missing-article | 法源在库，条号未收录（arb） |
| 《仲裁法》第5条 | missing-article | 法源在库，条号未收录（arb） |
| 《安全生产法》第52条 | missing-law | 法源未收录 |
| 《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条 | missing-law | 法源未收录 |
| 《民事诉讼法》第35条 | missing-law | 法源未收录 |
| 《民法典》第6条 | missing-article | 法源在库，条号未收录（mfd） |

## 逐条明细

| 线索 | 接入前 | 接入后 | 命中 id |
| --- | --- | --- | --- |
| 《仲裁法》第16条 | missing-article | missing-article | — |
| 《仲裁法》第5条 | missing-article | missing-article | — |
| 《劳动合同法》第12条 | missing-article | verified | lct:十二 |
| 《劳动合同法》第17条 | missing-article | verified | lct:十七 |
| 《劳动合同法》第19条 | verified | verified | lct:十九 |
| 《劳动合同法》第20条 | verified | verified | lct:二十 |
| 《劳动合同法》第22条 | verified | verified | lct:二十二 |
| 《劳动合同法》第23条 | verified | verified | lct:二十三 |
| 《劳动合同法》第24条 | verified | verified | lct:二十四 |
| 《劳动合同法》第30条 | verified | verified | lct:三十 |
| 《劳动合同法》第31条 | verified | verified | lct:三十一 |
| 《劳动合同法》第36条 | missing-article | verified | lct:三十六 |
| 《劳动合同法》第39条 | verified | verified | lct:三十九 |
| 《劳动合同法》第46条 | verified | verified | lct:四十六 |
| 《劳动合同法》第47条 | verified | verified | lct:四十七 |
| 《劳动合同法》第72条 | missing-article | verified | lct:七十二 |
| 《劳动合同法》第9条 | verified | verified | lct:九 |
| 《劳动法》第36条 | missing-article | verified | ll:三十六 |
| 《劳动法》第39条 | missing-article | verified | ll:三十九 |
| 《劳动法》第41条 | verified | verified | ll:四十一 |
| 《劳动法》第44条 | verified | verified | ll:四十四 |
| 《安全生产法》第52条 | missing-law | missing-law | — |
| 《工伤保险条例》第2条 | verified | verified | wir:二 |
| 《最高人民法院关于适用〈仲裁法〉若干问题的解释》第7条 | missing-law | missing-law | — |
| 《民事诉讼法》第35条 | missing-law | missing-law | — |
| 《民法典》第497条 | verified | verified | mfd:四百九十七 |
| 《民法典》第506条 | verified | verified | mfd:五百零六 |
| 《民法典》第533条 | missing-article | verified | mfd:五百三十三 |
| 《民法典》第543条 | verified | verified | mfd:五百四十三 |
| 《民法典》第563条 | verified | verified | mfd:五百六十三 |
| 《民法典》第565条 | missing-article | verified | mfd:五百六十五 |
| 《民法典》第584条 | verified | verified | mfd:五百八十四 |
| 《民法典》第585条 | verified | verified | mfd:五百八十五 |
| 《民法典》第590条 | verified | verified | mfd:五百九十 |
| 《民法典》第618条 | missing-article | verified | mfd:六百一十八 |
| 《民法典》第621条 | verified | verified | mfd:六百二十一 |
| 《民法典》第6条 | missing-article | missing-article | — |
| 《社会保险法》第58条 | verified | verified | sil:五十八 |

