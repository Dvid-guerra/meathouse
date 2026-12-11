const uuid = /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
const hasText = value => typeof value === "string" && value.trim() !== "";
const count = value => Number.isSafeInteger(value) && value >= 1;

function requireField(condition, message) {
  if (!condition) throw new Error(message);
}

function nullableAmount(value, field) {
  const cents = Math.round(value * 100);
  requireField(value === null || (Number.isSafeInteger(cents) && value >= 0 && cents / 100 === value),
    field + " debe ser un número con hasta dos decimales o null.");
  return value;
}

export function readDispatch(input) {
  requireField(input?.version === 1 && input.tipo === "salida_a_destace" &&
    input.sistemaOrigen === "porci-control" && input.destino === "don-guerra-meat-house",
    "Selecciona una salida a destace v1 de Porci Control destinada a Don Guerra Meat House.");
  requireField(typeof input.idSalida === "string" && uuid.test(input.idSalida), "El identificador de la salida no es un UUID v4.");
  requireField(typeof input.folio === "string" && /^DG-\d{4}-\d{4}$/.test(input.folio), "El folio debe tener el formato DG-AAAA-NNNN.");
  const date = new Date(input.fechaSalida + "T00:00:00Z");
  requireField(typeof input.fechaSalida === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.fechaSalida) && Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === input.fechaSalida && input.folio.slice(3, 7) === input.fechaSalida.slice(0, 4),
    "Revisa la fecha de salida y el año del folio.");
  requireField(Array.isArray(input.origenes) && input.origenes.length > 0, "La salida debe tener al menos un origen.");
  const origenes = input.origenes.map(origin => {
    requireField(hasText(origin?.referencia) && hasText(origin?.nombre) && count(origin?.cantidadCerdos),
      "Cada origen necesita referencia, nombre y cantidad de cerdos.");
    return {referencia:origin.referencia, nombre:origin.nombre, cantidadCerdos:origin.cantidadCerdos};
  });
  requireField(count(input.cantidadCerdos) && origenes.reduce((n,o)=>n+o.cantidadCerdos,0) === input.cantidadCerdos,
    "La cantidad de cerdos no coincide con la suma de los corrales.");
  requireField(typeof input.observacion === "string" && [...input.observacion].length <= 300,
    "La observación debe ser texto de hasta 300 caracteres.");
  return {version:1, tipo:input.tipo, sistemaOrigen:input.sistemaOrigen, destino:input.destino,
    idSalida:input.idSalida.toLowerCase(), folio:input.folio, fechaSalida:input.fechaSalida, origenes,
    cantidadCerdos:input.cantidadCerdos,
    pesoTotalEnPieLb:nullableAmount(input.pesoTotalEnPieLb,"El peso en pie"),
    costoGranjaTotalGTQ:nullableAmount(input.costoGranjaTotalGTQ,"El costo de granja"),
    observacion:input.observacion};
}

// Reconstruct the contract before comparing: Firestore does not preserve map key order.
export function alreadyImported(incoming, existing, folioOwner) {
  if (folioOwner && folioOwner !== incoming.idSalida) throw Error("Ese folio ya pertenece a otra salida. Revisa el archivo con la granja.");
  if (!existing) return false;
  if (JSON.stringify(readDispatch(existing)) !== JSON.stringify(incoming)) {
    throw Error("Ese identificador ya tiene una salida con datos distintos. Se conservó la recepción original.");
  }
  return true;
}

export function readShipmentDetail(rows) {
  if (rows == null) return {};
  requireField(Array.isArray(rows) && rows.length <= 200, "El detalle de envío debe ser una lista de cortes.");
  const cuts = new Set();
  const detalleEnvio = rows.map(row => {
    requireField(hasText(row?.corte) && row.corte.trim().length <= 60 && count(row.paquetes),
      "Cada corte enviado debe indicar su nombre y una cantidad positiva de paquetes.");
    const corte = row.corte.trim(), key = corte.toLowerCase();
    requireField(!cuts.has(key),"El detalle de envío repite un corte.");
    cuts.add(key);
    return {corte, paquetes:row.paquetes};
  });
  return {detalleEnvio};
}

