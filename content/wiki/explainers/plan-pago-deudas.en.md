---
title: "How the debt payoff calculator works"
---

If you have several debts (a credit card, a car loan, a personal loan) and a fixed amount each month to pay them, the question is **which one gets what is left** after the minimum payments. There are two classic methods:

- **Avalanche**: the extra goes to the debt with the **highest interest rate**. It is the one costing you the most each month, so mathematically you always pay the same or less interest.
- **Snowball**: the extra goes to the debt with the **smallest balance** (the starting balance: the order is fixed at the outset). You clear debts sooner, which keeps you going, although you usually pay a little more interest.

**How it is calculated.** Each month: (1) every debt accrues interest at its nominal annual rate divided by 12; (2) you pay every minimum payment; (3) whatever is left of the budget goes to each method's target debt. When a debt is paid off, its minimum payment does not leave your budget: it moves to the next debt, which is why the payment grows like a snowball. If money is left over in the month a debt is cleared, it moves to the next one that same month.

**Worked example.** Two debts and €200 a month: A, €1,000 at 24% (2% a month) with a €50 minimum; B, €500 at 12% (1% a month) with a €25 minimum. After the minimums, €125 is left.

- **Avalanche** (goes to A): after the first month A is at 1,000 × 1.02 − 50 − 125 = **€845** and B at 500 × 1.01 − 25 = **€480**. A is paid off in month 7 and B in month 9; you pay about **€106** in interest.
- **Snowball** (goes to B): after the first month B is at 505 − 25 − 125 = **€355** and A at 1,020 − 50 = **€970**. B is paid off in month 4 and the €89 left over that month moves to A, paid off in month 9; you pay about **€129** in interest.

Both finish in 9 months, but the avalanche saves about €23. With the default values (three debts totalling €13,000 and €600 a month) both take 24 months and the avalanche saves about €126.

**If the budget falls short.** If what you put in each month is less than the sum of the minimum payments, the calculator tells you how much is missing and computes no plan: skipping a minimum payment brings late fees and default interest that are not modelled here. And if the budget barely covers the interest, the debt never ends.

**An important note.** Enter the **nominal rate** (TIN in Spain), not the APR or TAE: it is the rate the lender computes interest with. The TAE is higher because it includes monthly compounding and fees. *Revolving* credit cards are usually the most expensive debt; read [how revolving cards work](/aprende/tarjetas-revolving) and [the difference between TAE and TIN](/aprende/tae-vs-tin).
