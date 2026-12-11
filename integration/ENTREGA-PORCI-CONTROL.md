# Entrega para Claude · Porci Control → Don Guerra Meat House

El receptor de producción está activo en el proyecto Firebase `guerrameathouse`. El método de entrega es una transacción autenticada de Firestore. El mostrador escucha las altas en tiempo real y permite recibir el primer paquete desde **Lotes → Abrir recepción**.

## Instalar en las Functions de Porci Control

1. Copia `don-guerra-recepciones-1.0.0.tgz` de esta carpeta a `functions/vendor/` de Porci Control. Desde `functions/`, ejecuta `npm install ./vendor/don-guerra-recepciones-1.0.0.tgz`. Incluye el archivo en el código fuente que despliegues. El paquete usa el runtime Node 22 del proyecto.
2. Con la autorización del responsable de Porci Control, configura el secreto en el proyecto emisor. En la PC de David, desde la carpeta de **Meat House**, con el mismo usuario de Windows, ejecuta `& .\integration\configurar-secreto.ps1`. Este script copia la contraseña cifrada local al secreto `DG_MEAT_PUBLISHER_PASSWORD` de `agroporcina`. El paquete distribuible contiene solo el código y la configuración web pública.
3. Vincula ese secreto a la función que procesa la cola de salidas confirmadas. Usa la cuenta técnica de recepción integrada en el paquete. El método ya inicializa el cliente Firebase del proyecto de destino.

```js
import { defineSecret } from "firebase-functions/params";
import { publishDispatch } from "don-guerra-recepciones";

const password = defineSecret("DG_MEAT_PUBLISHER_PASSWORD");
// Incluye secrets: [password] en las opciones de la función emisora.
// Dentro del handler, al procesar un registro confirmado de la cola:
const entrega = await publishDispatch(salidaV1, password.value());
```

## Confirmación y reintentos

Envía el objeto del contrato v1 (el mismo que exporta el botón JSON). La llamada devuelve `{ idSalida, folio, duplicada }` después de confirmar la transacción. Tanto `duplicada: false` como `duplicada: true` confirman la entrega. Guarda ese resultado en la cola. Si se interrumpe la conexión o la función termina antes de actualizar su cola, vuelve a enviar el mismo objeto con el mismo identificador. Si cambió el contenido del mismo identificador, o el folio ya pertenece a otra salida, registra el conflicto para revisión. El contrato v1 representa salidas confirmadas; las anulaciones siguen el aviso manual existente.

La contraseña solo se usa en el servidor emisor. El emisor puede consultar documentos individuales de salidas y reservas de folio y crear ambos en una transacción. En la carnicería los paquetes los registra el personal de mostrador.

## Comprobación conjunta

Una vez desplegada la función emisora, abre **Lotes** en Meat House con la cuenta del operador y conexión a Firestore. Al confirmar la siguiente salida real en la granja debe aparecer como **Pendiente de recibir**. Abre esa recepción y registra el primer paquete. Los ejemplos JSON y las pruebas automáticas se usan en demo o emulador.
