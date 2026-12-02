# IME en la web: Informe de Movimiento Económico de farmacia

Documento de trabajo. Empezó el 2026-11-11, pedido del usuario: «implementar el IME en la web, para registrar las ventas de farmacia mediante el T6». Reemplaza las hojas **IME** e **IME-CONSULTAR** del libro **INFOSISMED v4.1** (ver `docs/ICI_SISMED.md` §1). **Léelo antes de tocar el IME.**

Los datos del libro (informes guardados, T6, guías) no se copian al repositorio: son de los establecimientos. Este documento guarda solo reglas, decisiones y cifras de comprobación.

---

## 1. Qué hace hoy el libro INFOSISMED

Analizado el 2026-10-18 y, con el libro completo que pasó el usuario el 2026-12-01, otra vez celda por celda y macro por macro.

### 1.1 El formato

- **Qué es:** «Informe de Movimiento Económico» de la farmacia del establecimiento («SISMED - IME · Centros y puestos de salud»). La hoja que se imprime (IME-CONSULTAR, A4 vertical) lleva el título **«ANEXO N° 06»**; ese título es del propio libro: no se encontró una norma publicada que describa el IME (se buscó el 2026-12-01; la directiva del SISMED 249-MINSA/2018-DIGEMID y el Oficio 2392-2025 de DIGEMID sobre el financiamiento del SIS no lo nombran). **Lo que vale es cómo lo trabaja el usuario.**
- **Cabecera:** red, microred, nombre y código del establecimiento, mes y año.
- **Salidas por venta (boletas de venta):** serie, del, al; «Demanda» (al − del + 1) y «Exonerados / anulados»; boletas externas.
- **Importe total de ventas en el mes:** venta (= suma de los T6), SIS e intervención sanitaria (= fondos que entrega la DISA).
- **N° de recetas del mes por componente**, emitidas y dispensadas: por demanda (boletas − anuladas), SIS, intervención sanitaria, exoneraciones y donaciones. SIS e intervención salían de la hoja de control de recetas.
- **Cálculo del saldo para compra de medicamentos (90 %):** A) saldo anterior · B) 90 % de las ventas · C) 90 % del fondo SIS · D) 90 % del fondo de intervención · E) valorización de exoneraciones (columna L del ICI) · fondo total disponible · ( − ) valor del abastecimiento del mes · saldo.
- **Cálculo del saldo para gastos (10 %):** lo mismo con el 10 % y ( − ) gastos efectuados en el mes (bienes y servicios).
- **Saldo total** (90 % + 10 %).
- **Cálculo de reembolsos** (SIS e intervención): A) reembolso pendiente del mes anterior · B) consumos valorados del mes (formato ICI) · total · ( − ) fondo entregado en el mes · saldo de deuda al final del mes. A su lado, la tabla de fondos que la DISA acredita (fecha, N° de documento, SIS, intervención).
- **Relación de depósitos al banco** (fecha, N° de T6 o papeleta, importe; hasta 25), **abastecimiento de medicamentos** (fecha, guía de remisión, importe) y **bienes y servicios financiados con el 10 %** (fecha, partida, detalle, documento fuente, importe).
- **Regularización de depósitos:** hasta 6 meses anteriores con su monto, más «otro motivo»; queda un texto como «Se depositó S/.3178 de OCTUBRE y se regularizó: S/.424.5 de SETIEMBRE».
- **Casos:** «No hubo venta» (boletas y recetas por demanda en 0; pregunta si hay un T6 que regularizar), «No se depositó» (pide la venta no depositada, que queda como deuda), el hospital 06502 (sin esos dos casos; recetas SIS e intervención escritas a mano).
- **Impresión:** tres firmas (jefe del establecimiento, responsable de farmacia y V°B° de economía).

### 1.2 Cómo calcula de verdad (comprobado)

Comprobado el 2026-12-01 con los datos guardados: **1 814 IME de 35 establecimientos de la Red Bellavista, de mayo 2022 a noviembre 2026** (octubre 2026 completo con 34; noviembre con 8, el usuario aún recibe informes), **2 508 líneas de T6 y 4 091 guías**. De los 1 779 meses que tienen el mes anterior, `imeMonth` (`services/imeCalc.ts`) da lo mismo que el libro al céntimo en todos menos 7, que son correcciones a mano en el libro (dos T6 repetidos, cinco guías cambiadas después).

- **Venta = lo depositado:** la suma de los T6 del mes, regularizaciones incluidas. El 90 % y el 10 % se calculan sobre eso.
- **El saldo del 90 % solo sube:** «( − ) Valor del abastecimiento del mes» está fijo en 0.
- **Las guías bajan el reembolso SIS pendiente**, no el 90 %: la celda «( − ) Fondo entregado en el mes» del SIS toma el total de las guías. Reembolso SIS = anterior + consumo SIS valorizado del ICI − guías. En la red, de enero a octubre de 2026: **depositado S/ 45 797, consumo SIS S/ 2,41 millones, guías S/ 2,37 millones**; las guías reponen lo que se entregó por SIS.
- **Nunca se usaron:** consumo valorizado de intervención sanitaria (su reembolso siempre en 0), valorización de exoneraciones, bienes y servicios del 10 % (por eso el 10 % tampoco bajó) y fondos entregados por la DISA.
- **La deuda** (venta no depositada) se escribía a mano en el caso «No se depositó».

### 1.3 Dónde lo guarda

Hojas ocultas. Cada fila se identifica con un texto: código + MES + año (`06515NOVIEMBRE2026`), y las de detalle con un número de orden al final (`06515NOVIEMBRE20261`). La macro inserta arriba lo último registrado.

| Hoja | Columnas |
|---|---|
| `DATOS_IME` (28) | clave · serie, del, al · venta · demanda · exonerados · externas · E-90 %, saldo 90 % · E-10 %, saldo 10 % · recetas emitidas (demanda, SIS, interv., exoneraciones, donaciones) · recetas dispensadas (las mismas) · consumo valorado SIS, reembolso pendiente SIS · consumo valorado interv., reembolso pendiente interv. · texto de la regularización · deuda (texto: «57.40») |
| `DATOS_T6` | clave + línea · fecha (o «No venta» / «No deposito») · N° de T6 · importe |
| `DATOS_ABASTECIMIENTO` | clave + línea · fecha · guía · importe |
| `DATOS BIENES Y SERVICIOS` | clave + línea · fecha · partida · detalle · documento · importe (vacía) |
| `PORCONCEPTO DE SIS-INTERVENSION` | clave + línea · fecha · documento · SIS · intervención (vacía) |
| `ESTABLECIMIENTOS` | código · nombre · microred · responsable de farmacia · celular · correo |

Las fechas vienen de muchas formas: número de serie de Excel, «05/10/2026», «05/10/26», con un 7 en lugar de la barra («10/0872023», Mayús + 7) o periodos de texto («06/21 - 12/21»). `bookDate` las lee y deja como texto las que no son una fecha (71 de 6 055).

### 1.4 Lo que no se debe repetir

- «Eliminar» borraba lo último registrado de **cualquier** establecimiento, no el que se veía, y dejaba T6 y guías huérfanos. No había «editar».
- El año salía de la fecha de hoy y el mes anterior de `TEXT(...,"MMMM")` (idioma de Windows).
- Los saldos se guardaban como valores: corregir un mes no corregía los siguientes. Sin mes anterior, el saldo daba «No hay datos» o 0 sin aviso.
- `Val()` cortaba los decimales con coma («12,50» → 12).
- Contraseñas escritas en el código y protección que no protegía nada; valores fijos (red «BELLAVISTA», 06502, 25 filas).

---

## 2. Decisiones del usuario

| Tema | Decisión |
|---|---|
| Quién registra (2026-11-11) | **El responsable de farmacia** registra el IME de su establecimiento. |
| Quién revisa (2026-11-11) | **Solo el responsable de su UNGET.** La DIRESA **no** lo ve. |
| Venta y deuda (2026-11-11) | Se registran los **depósitos T6** y la web los **compara con la venta valorizada del mes del SISMED** (VENTA × PRECIO): si se depositó menos, sale la deuda. |
| Saldos y guías (2026-12-01, **reemplaza** lo del 2026-11-11) | **Como el libro:** las guías bajan el **reembolso SIS pendiente**; el 90 % sube con el 90 % de lo depositado y no baja; el 10 % sube con el 10 % y baja con los gastos de bienes y servicios. (El 2026-11-11 se había decidido que el 90 % bajara con las guías, porque se le dijo al usuario que las compras nunca se restaban; sí se restaban, del reembolso SIS. Con las cifras de 2026, restarlas del 90 % lo dejaba muy en negativo.) |
| Qué guías (2026-12-01) | **Solo las de referencia SISMED**, sin Estrategia ni Transferencias, con la regla de las «Guías valorizadas» de Revisión de guías (`referenceGroup`, `countsForIme`). |
| De dónde salen los datos del SISMED (2026-12-01) | **La web lee la carpeta `DATOS` del SISMED del establecimiento**, como Revisión de guías (Chrome y Edge; en otro navegador se suben los archivos): venta y consumos valorizados (TFORMDET), recetas por componente (TFORMATO) y guías de ingreso del mes (TMOVIM). A mano solo los T6, las boletas y los gastos. |
| Historial del libro (2026-12-01) | **Se importa todo**, tal cual (IME, T6 y guías; desde el 2026-12-02 la UNGET puede regularizar sus deudas, §4.1), para consultarlo e imprimirlo; los saldos del último mes del libro son el punto de partida. La importación **se puede repetir**: solo agrega o actualiza meses. |
| Desde cuándo (2026-12-01) | La web empieza con **enero 2027** (se registra en febrero): en diciembre los responsables aún no sabrán usarla. **Noviembre y diciembre 2026 se terminan en el libro** y se importan después. |
| Un IME por establecimiento (2026-12-01) | **Uno solo**, con todas sus farmacias y puestos comunales sumados: los puestos no venden, su venta pasa a la farmacia principal. |
| Boletas (2026-12-01) | Las escribe el responsable; si se pueden sacar del SISMED, mejor (pendiente comprobar con un `TVENTA.DBF` real si el número de boleta queda guardado). La web **revisa que la numeración siga** a la del mes anterior (si salta, que lo sustente: talonario perdido, boleta perdida…) y que **las boletas usadas menos las anuladas o de exoneración den las ventas por demanda del SISMED**. |
| Depósitos (2026-12-01) | **Cada T6 dice qué paga**: la venta del mes, la deuda de un mes anterior o varias, con su monto (como el «Regularizar depósitos» del libro). **El sistema no decide solo**: una deuda vieja (por ejemplo de personal que ya salió) puede quedarse sin pagar mucho tiempo, así que un T6 no paga necesariamente lo más antiguo. Se probó pagar primero lo más antiguo y el usuario lo rechazó. |
| Deudas de meses anteriores (2026-12-01) | Se ven **mes por mes** en el IME y en la pantalla del responsable («Lo que debe depositar»), y la UNGET ve cuánto debe cada establecimiento y desde hace cuántos meses. |
| Que sea fácil (2026-12-01, con mucho énfasis) | **«Tiene que ser 100 % amigable»**: el personal no sabe manejar computadora. El primer prototipo (un formulario con todo a la vista) se rechazó por complicado. Ahora es un **asistente de 5 pasos**, una pregunta por pantalla, con lo del SISMED ya escrito y **validaciones para cada caso real**. **No agregar lo que el usuario no pidió** («no hagas cosas que no te digo»; el libro «es bien sencillo»). |
| Pantalla principal del responsable (2026-12-01) | **Sin bloques grandes arriba** (se rechazó el aviso «Falta registrar», el recuadro de deudas y los indicadores): entra **directo a su IME del mes**; sus IME anteriores van en otra pestaña, «Registrados». Las deudas se ven dentro del paso de depósitos. |
| Corregir (2026-12-01) | El responsable **puede corregir** su IME si se equivocó. El **informático SISMED de la UNGET** lo corrige cuando le llevan el informe y **queda corregido**: no hay aprobar ni observar, ni vuelve a la farmacia. |
| Cómo se deposita (2026-12-02, explicado por el usuario) | El responsable llena el IME y, si debe, paga la deuda con un T6. **Un establecimiento** suele hacer un solo T6 al mes por toda su venta; si debía 20 y vendió 30, muchas veces hace un solo T6 de 50, o solo uno de 20 para el mes anterior. **El hospital** hace varios T6 (cada tres días): uno de ellos es de la deuda que arrastra y los demás son parte de la venta; lo que falta de la venta queda como deuda del mes siguiente. Por eso cada T6 dice qué paga (§3). |
| Revisión de la UNGET (2026-12-02) | Rechazado: la tabla con un detalle en ventana («no me sirve… ese detalle está horrible… las vistas que estás haciendo están demasiado básicas»). El informático **revisa el T6, las ventas y las boletas y corrige ahí mismo**: página entera por establecimiento (§3.3). |
| Deudas antiguas del libro (2026-12-02) | Las registra el responsable, pero **el informático también puede regularizarlas**: revisa los T6 y corrige si se llenó mal. En un mes del libro la UNGET anota qué deudas pagaron sus T6 y cuánto quedó debiendo (§4.1); así se cierran, por ejemplo, las del hospital de febrero y marzo 2026 si sus T6 dicen que se pagaron. |

---

## 3. Cálculo en la web (`services/imeCalc.ts`)

- `imeMonth(saldosDelMesAnterior, datos)` arma todas las cifras del Anexo 06 de un mes: venta (lo depositado), lo regularizado, los bloques del 90 % y del 10 %, el saldo total, los reembolsos SIS e intervención, la deuda y los saldos con que cierra.
- **Deuda, mes por mes** (`applyDeposits`): a lo que se debía de cada mes anterior se suma la venta del mes, y cada T6 paga lo que dice (`paga`; sin reparto, la venta del mes). Queda la lista de lo pendiente por mes (`deudas` de los saldos) y lo pagado de más aparte. Sin venta del SISMED (meses importados) lo depositado solo paga deudas anteriores. Un mes importado del libro trae sus deudas mes por mes, armadas con DEUDA y MESES REGULARIZADOS (§4.1).
- `imeChain` recorre los meses de un establecimiento: un mes importado trae sus saldos guardados; uno de la web los calcula **desde el mes anterior en el momento**, así que corregir un mes corrige los siguientes. **Si falta el mes anterior no se calcula** y se avisa (`missingPrevious`).
- `siteBalances` (`services/imeStore.ts`, 2026-12-02) recalcula los saldos de **todos** los meses de un establecimiento: los del libro conservan sus saldos de 90 %, 10 % y reembolsos y rehacen sus deudas desde las del mes anterior (lo regularizado por la UNGET o, si no, MESES REGULARIZADOS y DEUDA); los de la web se calculan enteros. Lo usan corregir, regularizar e importar.
- Todo se redondea a céntimos en cada paso.

### 3.1 Validaciones (cada caso real que contó el usuario el 2026-12-01)

Dos niveles: **error** (hay que corregirlo para seguir) y **explicar** (puede pasar de verdad; el responsable toca un motivo frecuente o escribe otro, y la explicación va con el IME para la UNGET).

| Caso | Nivel | Función |
|---|---|---|
| Vendió y no depositó; vendió 10 y depositó 9; solo depositó la deuda del mes pasado; tres meses sin depositar | Queda como deuda de su mes, sin pedir nada más | `applyDeposits` |
| Un T6 paga varios meses | El T6 marca qué paga y cuánto a cada uno; lo repartido tiene que sumar el importe, no se paga más de lo que se debía de un mes ni un mes que no se debía | `checkDeposits` |
| Para la venta del mes depositó más de lo que vendió | Explicar (revisar importes) | `checkDeposits` |
| T6 sin número, con letras, repetido en el mes o ya usado en otro IME; sin fecha, con fecha futura; sin importe | Error | `checkDeposits` |
| T6 con fecha antes del mes o más de 10 días después de cerrarlo | Explicar | `checkDeposits` |
| Boletas: «al» menor que «del», rangos que se pisan, más anuladas que usadas, faltan con ventas | Error | `checkBoletas` |
| La numeración no sigue a la del mes pasado (salto) o cambió de serie | Explicar | `checkBoletas` |
| Empieza en una boleta ya usada el mes pasado | Error | `checkBoletas` |
| Boletas usadas − anuladas ≠ ventas del SISMED | Explicar | `checkBoletas` |
| Sin ventas | No se piden boletas; si no debe nada, tampoco depósito | asistente |
| Gastos del 10 %: incompletos, fuera del mes o más que el saldo | Error / explicar / error | `checkExpenses` |
| Falta el IME del mes anterior | No se calcula | `imeChain` |

### 3.2 El asistente (prototipo del 2026-12-01)

1. **Ventas:** lo que dice el SISMED, en frases («Vendió S/ 845,20 · 15 ventas con boleta», recetas SIS e intervención, guías SISMED). No se escribe nada; si algo no cuadra, se corrige en el SISMED y «Volver a leer».
2. **Boletas** (solo con ventas): la serie y la primera boleta ya vienen del mes anterior; se escribe la última y cuántas se anularon (botones − y +). Debajo, «Usó 15 boletas = 15 ventas. El SISMED tiene 15 ✓».
3. **Depósitos:** «Lo que tenía que depositar» (deudas por mes + venta del mes = total), «¿Depositó en el banco?» con dos botones grandes y los T6. Si debe meses anteriores, cada T6 pregunta «¿Qué pagó con este T6?» (venta del mes ya marcada; se marcan las deudas que pagó y, si son varias, cuánto a cada una). Debajo, «Así queda»: qué se pagó y qué sigue debiendo.
4. **Gastos del 10 %:** «¿Compró algo con el 10 %?» con el saldo disponible.
5. **Guardar:** el resumen en frases, las explicaciones y las cifras del Anexo 06; «Guardar IME» (o «Guardar cambios» al corregir).

El pie lleva «Atrás» y «Siguiente»; «Siguiente» no avanza mientras haya algo en rojo o en amarillo sin explicar, y dice por qué. La UNGET ve por mes quién falta, cuánto depositó cada uno, cuánto debe y desde hace cuántos meses, abre cada IME con sus explicaciones y lo **corrige** con el mismo asistente (o lo registra si falta).

### 3.3 El IME en pantalla: el formato del libro (`components/ImeReview.tsx`, 2026-12-02)

**Vigente desde el 2026-12-02 (pedido del usuario: «no quiero cambiar demasiado… que se mantenga la manera de cómo se trabaja»).** El IME se ve, se registra y se corrige **con la forma de la hoja IME del libro (Anexo 06)**, para el responsable y para la UNGET: banda de título, casillas de microred, establecimiento, código y mes, y los bloques del libro con sus mismos nombres (boletas e importe de ventas, recetas, 90 %, 10 % y saldo total, depósitos al banco, abastecimiento, reembolsos y la deuda al cierre). **Registrar** es escribir en las casillas (boletas, T6) después de leer el SISMED; **corregir** es tocar «Corregir» y escribir en las mismas casillas. Se rechazaron antes: el asistente por pasos para la UNGET, una página con cuatro comprobaciones de colores, pestañas y columna lateral («demasiado básico», «abarrotado»). El asistente por pasos ya no se usa (queda en `ImeWizard.tsx` por si se vuelve a él).

- **Orden (2026-12-02, pedido del usuario):** arriba, salidas por venta (boletas y luego importe de ventas) | recetas y debajo reembolsos; luego 90 % | 10 % y el **saldo total (100 %) en toda la fila**, porque es de los dos; al final las listas que crecen, depósitos al banco | abastecimiento (el hospital tiene muchos T6: abajo no empujan nada), y la deuda al cierre en toda la fila.
- **«Recursos que acredita la DISA» no va** (pedido del usuario: «nunca recuerdo haber visto eso»): en el libro la hoja `PORCONCEPTO DE SIS-INTERVENSION` está vacía. Los fondos se siguen guardando (vacíos) para el cálculo.
- **Bienes y servicios con el 10 % no va** (pedido del usuario: «ya no lo usamos»): en el libro nunca se registró uno (hoja `DATOS BIENES Y SERVICIOS` vacía); servía para anotar compras pagadas con el 10 % de la venta, que bajaban el saldo del 10 %. El bloque del 10 % sigue, con «( − ) Gastos» en 0.
- **Abastecimiento:** todas las guías de ingreso del almacén del mes, con su referencia (`MOVREFE`). Entran al IME las SISMED (`countsForIme`); las demás salen en gris, tachadas y «no entra». Al registrar o corregir se marca o desmarca cada una (`ime` de la guía, `guideInIme`), porque la referencia puede engañar. El total es el de las que entran.

#### Antes: la revisión de la UNGET en página propia (reemplazada el mismo día)

La lista del mes tiene una columna **«Revisar»** con lo que no cuadra (`reviewMonth` de `services/imeReview.ts`): «Depositó menos» / «No depositó», «Salto de boletas», «Cambio de serie», «Boletas repetidas», «Boletas no cuadran», «T6 fuera de fecha», «Depositó de más», «T6 con error», «T6 no suman» (meses del libro: sus T6 no dan lo que el libro dice que depositó) y cuántas explicaciones dio el responsable; el filtro «Con algo que revisar» y el indicador «Por revisar» los juntan.

Al tocar un establecimiento se abre su **página de revisión**, entera (no una ventana):

- **Cabecera oscura:** establecimiento, mes (con ‹ › y lista), estado (Registrado, Del libro, Corregido o Regularizado por la UNGET, Falta registrar), quién lo registró y quién lo corrigió, y ‹ N de M › para pasar al siguiente de la lista sin volver a ella.
- **Cuatro comprobaciones:** venta del mes frente a lo depositado para ella, boletas (frente a las ventas del SISMED y su numeración), los T6 y la deuda al cierre. Cada una dice en palabras qué pasa y lleva a su sección.
- **Depósitos (T6):** número, fecha, importe y **qué paga** cada uno (venta del mes o la deuda de un mes, con su monto).
- **Lo que tenía que depositar** (`monthLedger`): una fila por deuda de meses anteriores y otra por la venta del mes, con *debía · pagó este mes · queda*. Es la cuenta que el informático compara con los T6.
- **Boletas**, **ventas y recetas del SISMED** (o del libro), **guías SISMED**, **gastos del 10 %** y **lo que explicó el responsable**. A la derecha, las **cifras del Anexo 06**.

**La UNGET corrige ahí mismo** un mes de la web: toca un T6 (número, fecha, importe y qué paga), las boletas o un gasto, lo cambia en su ventana, y abajo aparece «Cambios sin guardar · Descartar · Guardar corrección». Lo que está en rojo no deja guardar; lo que pide explicación no la pide al informático. Al salir con cambios sin guardar se pregunta. Si el mes **falta**, lo registra leyendo el SISMED del establecimiento («Leer el SISMED y registrarlo»). Al guardar se recalculan los meses siguientes (`laterBalances`) y queda «Corregido por …» (`corrected_by`).

**La farmacia** ve la misma página desde «Registrados», sin editar; su «Corregir» abre su asistente.

## 4. Importación del libro (`services/imeBook.ts`)

`readImeBook(archivo)` lee solo las hojas del IME (0,4 s con el libro real) y devuelve cada mes con sus boletas, recetas, consumos, saldos guardados, texto de regularización, «No venta» / «No depósito», depósitos, guías, gastos y fondos, ordenados por establecimiento y mes, más la lista de establecimientos. Las líneas de detalle de un mes sin IME guardado se cuentan aparte (`orphans`) y no se importan.

### 4.1 Deudas del libro y sus pagos (`services/imeBookDebts.ts`, 2026-12-01)

El libro anota la deuda en dos columnas de `DATOS_IME` (revisado en las macros del libro):

- **DEUDA** (AB): lo que faltó depositar **de la venta de ese mes** («Clic aquí si faltó depositar ventas del mes», formulario `deuda`). Se anota desde **enero 2025**; antes está vacía.
- **MESES REGULARIZADOS** (AA): en el mes del pago, qué deudas de meses anteriores se pagaron y cuánto. Lo arma el formulario «Regularizar depósitos» (hasta seis meses de `LISTA_MESES`, **sin año**, con su monto, y «otro motivo»): «Se depositó S/.0 de SETIEMBRE y se regularizó: S/.779.6 de AGOSTO»; sin venta en el mes, «Se regularizó el depósito de: S/.270.9, Motivo: deuda de agosto». Antes de 2025 se escribía a mano («Noviembre, Diciembre», «Octubre S/. 913.80 Del T6: …»).

Al importar, `bookDebtChain` recorre los meses de cada establecimiento y deja en los saldos de cada mes **todas** las deudas que siguen sin pagar, mes por mes (antes se importaba solo la del propio mes y se perdían las anteriores: P.S. 06515 cerraba octubre 2026 debiendo «238,30» cuando debía 369,00), y en `pagos` lo que ese mes pagó de meses anteriores:

- El mes sin año es el último con ese nombre antes del pago.
- Si el mes nombrado no debe nada, el pago va a la deuda **del mismo monto** (en marzo 2026 dos establecimientos eligieron «ENERO» y la deuda era de febrero; «DEUDA DE INVENTARIO» de S/ 611,30 paga la deuda de 611,30).
- Un mes **sin texto** que depositó justo lo que se debía se toma como pago y se marca «deducido» (4 casos en el libro: el responsable no llenó la regularización).
- Lo que no se puede cruzar no cambia nada (pagos de diciembre 2024 o antes, cuando no se anotaba la deuda; «saldo de más»); el texto del libro se ve tal cual en el detalle del mes.

Con el libro real: 268 pagos anotados y 4 deducidos; quedan S/ 5 243,72 por depositar en total, casi todo de setiembre a noviembre 2026. Las deudas más antiguas que siguen abiertas (hospital 06502: febrero y marzo 2026, S/ 1 830,90; 06525 noviembre 2025 y febrero 2026; 06785 febrero 2026) son meses en que hubo depósitos sin texto de regularización: solo quien revise los T6 puede decir si se pagaron.

**Para que la web tenga las deudas corregidas hay que volver a importar el libro** (⋯ → «Importar del libro INFOSISMED»): reemplaza los meses del libro y no toca los registrados en la web.

**Regularizar un mes del libro (2026-12-02).** Solo la UNGET y el ADMIN (`app_ime_regularize`). En la página de revisión, «Regularizar» abre los T6 del mes y lo que se debía al empezarlo: se anota cuánto pagó de cada deuda y cuánto quedó debiendo de la venta del mes, con una nota opcional. Queda en el mes como `regularizado` y reemplaza lo leído de MESES REGULARIZADOS y DEUDA; «Volver a lo del libro» lo quita. Los saldos del 90 %, del 10 % y de los reembolsos del libro no cambian: solo las deudas, de ese mes y de **todos los siguientes** (`siteBalances` de `services/imeStore.ts` rehace las deudas de los meses del libro desde el anterior y calcula enteros los de la web). **Volver a importar el libro no pisa un mes regularizado**, y al terminar la web recalcula los saldos de los establecimientos con meses de la web o regularizados (`app_ime_balances`). Los meses importados antes de este cambio no traen DEUDA aparte: sale de sus saldos (`bookOwnDebt`).

---

## 5. Plan

1. ~~Análisis del libro, cálculo e importación con pruebas~~ (2026-12-01).
2. ~~Prototipo de la pantalla~~ (aprobado el 2026-12-01: «sí, empieza a construirlo con Supabase»).
3. ~~Supabase, módulo y carga del libro~~ (2026-12-01): `supabase/SUPABASE_IME.sql` (tabla `ime_reports`, sin acceso directo; funciones `app_ime_month`, `app_ime_site`, `app_ime_t6_used`, `app_ime_save`, `app_ime_import`), `services/imeStore.ts`, módulo `PHARMACY_IME` con sus acciones «Registrar y corregir» e «Importar del libro INFOSISMED» y el botón de importar en el ⋯ de la UNGET. Probado en un PostgreSQL local con las reglas de quién ve qué y de punta a punta con el libro real.
4. ~~Lectura del SISMED~~ (2026-12-01): `services/imeSismed.ts` lee de la carpeta DATOS (recordada en este equipo) o de los archivos subidos la venta valorizada (`VENTA × PRECIO`), el consumo SIS (`SIS × PRECIO`) e intervención (`INTERSAN × PRECIO`) del TFORMDET, las recetas de TFORMATO y las guías de ingreso del almacén del mes de TMOVIM / TMOVIMDET (solo las de referencia SISMED).
5. Anexo 06 en PDF, con las tres firmas, y Excel del mes para la UNGET.
6. Listo antes de febrero 2027, con tiempo para que los responsables aprendan.

### Puesta en marcha

1. Publicar la web (se hace sola al unir el PR).
2. Ejecutar `supabase/SUPABASE_IME.sql` en el SQL Editor de Supabase (necesita `SUPABASE_DISPONIBILIDAD_HISTORIAL.sql`, ya aplicado). Sin él, el módulo dice qué archivo falta. **Si ya se ejecutó antes del 2026-12-02, se vuelve a ejecutar** (es idempotente): agrega quién corrigió (`corrected_by`, `corrected_at`), la regularización de meses del libro y el recálculo después de importar.
3. En Administración → Roles, dar el módulo «IME de farmacia» al rol del responsable de farmacia y al de la UNGET.
4. La UNGET importa el libro INFOSISMED (⋯ → «Importar del libro INFOSISMED»); se puede repetir cuando el libro tenga noviembre y diciembre 2026.

### Cómo funciona

- **El responsable de farmacia** entra directo a su IME del mes que sigue al último guardado (sin pasar del último mes cerrado); la pestaña «Registrados» tiene los anteriores. Primero se lee su SISMED; si el mes anterior no está, se dice cuál falta.
- **La UNGET** elige el mes y ve sus establecimientos: registrado, del libro o falta, la venta del SISMED, cuánto depositó (y en cuántos T6), cuánto debe y de qué meses, y qué revisar. Abre cada IME en su página de revisión (§3.3) y lo corrige ahí mismo (queda corregido); si falta, lo registra con los archivos del SISMED del establecimiento; de un mes del libro regulariza sus deudas (§4.1).
- **Al guardar**, la base revisa jurisdicción, que el mes esté cerrado, que exista el mes anterior, que no sea un mes del libro (esos solo se regularizan) y que ningún T6 esté en otro IME; la web manda los saldos recalculados de los meses siguientes, del libro y de la web.

### Pendiente

- Saber si `TVENTA` guarda el número de boleta (serie y número) para sacar las boletas solas. El usuario no puede pasar el archivo: lo revisa el Claude local que tiene el SISMED (se le dio el texto para pedírselo).
