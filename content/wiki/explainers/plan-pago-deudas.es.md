---
title: "Cómo funciona la calculadora para pagar deudas"
---

Si tienes varias deudas (una tarjeta, un préstamo del coche, un préstamo personal) y un dinero fijo al mes para pagarlas, la pregunta es **a cuál le das lo que sobra** después de las cuotas mínimas. Hay dos métodos clásicos:

- **Avalancha**: lo que sobra va a la deuda con el **tipo de interés más alto**. Es la que más te cuesta cada mes, así que matemáticamente siempre pagas menos intereses o lo mismo.
- **Bola de nieve**: lo que sobra va a la deuda con el **saldo más pequeño** (el saldo inicial: el orden se fija al empezar). Liquidas deudas antes y eso motiva a seguir, aunque normalmente pagas algo más de intereses.

**Cómo se calcula.** Cada mes: (1) cada deuda genera intereses a su TIN dividido entre 12; (2) pagas la cuota mínima de todas; (3) lo que queda del presupuesto va a la deuda objetivo de cada método. Cuando una deuda se liquida, su cuota mínima no desaparece de tu presupuesto: pasa a la siguiente deuda, y por eso el pago crece como una bola de nieve. Si en el mes en que liquidas una sobra dinero, ese mismo mes pasa a la siguiente.

**Ejemplo trabajado.** Dos deudas y 200 € al mes: A, 1.000 € al 24 % (un 2 % al mes) con cuota mínima de 50 €; B, 500 € al 12 % (un 1 % al mes) con cuota mínima de 25 €. Tras las mínimas sobran 125 €.

- **Avalancha** (va a A): el primer mes A queda en 1.000 × 1,02 − 50 − 125 = **845 €** y B en 500 × 1,01 − 25 = **480 €**. A se liquida en el mes 7 y B en el 9; pagas unos **106 €** de intereses.
- **Bola de nieve** (va a B): el primer mes B queda en 505 − 25 − 125 = **355 €** y A en 1.020 − 50 = **970 €**. B se liquida en el mes 4 y los 89 € que sobran ese mes pasan a A, que se liquida en el 9; pagas unos **129 €** de intereses.

Los dos terminan en 9 meses, pero la avalancha ahorra unos 23 €. Con los valores por defecto (tres deudas que suman 13.000 € y 600 € al mes) los dos tardan 24 meses y la avalancha ahorra unos 126 €.

**Si el presupuesto no llega.** Si lo que dedicas al mes es menor que la suma de las cuotas mínimas, la calculadora te dice cuánto te falta y no calcula ningún plan: dejar de pagar una cuota mínima trae recargos e intereses de demora que aquí no se modelan. Y si el presupuesto apenas cubre los intereses, la deuda no se termina nunca.

**Un apunte importante.** Introduce el **TIN**, no la TAE: es el tipo con el que el banco calcula los intereses. La TAE es mayor porque incluye la capitalización mensual y las comisiones. Las tarjetas *revolving* suelen ser la deuda más cara; lee [cómo funcionan las tarjetas revolving](/aprende/tarjetas-revolving) y [la diferencia entre TAE y TIN](/aprende/tae-vs-tin).
