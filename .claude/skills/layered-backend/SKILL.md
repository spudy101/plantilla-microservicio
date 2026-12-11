---
name: layered-backend
description: Criterio arquitectónico para backends por capas (KISS + YAGNI + SOLID pragmático). Úsalo al diseñar o implementar una funcionalidad de backend, al revisar código existente, al decidir si introducir una abstracción (puerto, adaptador, registro, inyección) o no, al dividir un service grande, al ubicar código en una capa, o cuando se discuta Clean Architecture, hexagonal, SOLID o inversión de dependencias.
---

# Backend por capas: guía de criterio

Esta guía no es una plantilla. Es la forma de **decidir**: cuándo una solución simple alcanza y cuándo
una abstracción paga su costo. Son defaults razonables, no reglas absolutas: si en un caso concreto
otra opción es claramente mejor, se toma esa y se deja escrito por qué.

## La filosofía en tres líneas

1. **KISS y YAGNI primero.** Código sencillo, responsabilidades claras, nada "por si acaso".
2. **SOLID como detector, no como objetivo.** No se escribe código para cumplir SOLID: se escribe buen
   código y se usa SOLID para encontrar problemas de diseño (una clase que cambia por muchas razones,
   un `if` que crece con cada variante, una regla de negocio escondida en la capa de datos).
3. **El acoplamiento se controla, no se elimina.** No toda dependencia necesita una abstracción, pero
   sí tiene que ser una decisión: qué puede depender de qué está claro y se verifica con tests.

## Cómo se aplica cada principio

| Principio | Postura | Por qué |
| --- | --- | --- |
| **S** Responsabilidad única | Siempre, como guía | Dividir lo que cambia por razones distintas casi no cuesta y evita archivos de mil líneas |
| **O** Abierto/cerrado | Cuando las variantes crecen de verdad | Un registro para tres casos fijos es ceremonia; para casos que no paran de aparecer, se paga solo |
| **L** Sustitución de Liskov | Siempre que haya herencia o contratos | Una implementación que rompe lo que el contrato promete es un bug esperando a ocurrir |
| **I** Segregación de interfaces | Siempre que haya contratos | Depender solo de lo que se usa es barato (documentar `deps` método por método, dobles mínimos en los tests) |
| **D** Inversión de dependencias | **Selectiva**: donde hay infraestructura o volatilidad | Cada abstracción tiene costo de mantenimiento |

**Sobre la D, que es la que más se malinterpreta:** aplicarla selectivamente no es ignorarla.

- **Sí se invierte** lo que es detalle de infraestructura o cambia por razones ajenas al negocio: base
  de datos y ORM, proveedores externos (correo, SMS, storage, pagos), hash de contraseñas, reloj,
  colas, transacciones, llamadas a otros servicios.
- **No se abstrae** lo estable e interno: funciones puras, cálculos, utilidades de formato, errores,
  logger, DTOs. Un puerto para una función que calcula intereses no protege de nada.
- **La inversión más barata primero**: inyección por constructor con la implementación real como
  default (`this.x = deps.x ?? realX`) da testabilidad y punto de reemplazo sin interfaces ni
  contenedor de dependencias. Los puertos explícitos llegan cuando hay una frontera con un proveedor
  externo o una segunda implementación real.

## Escalera de inversión: se sube solo lo necesario

| Nivel | Qué es | Cuándo alcanza |
| --- | --- | --- |
| 0. Import directo | `require('./money')` | Funciones puras, utilidades estables, errores, logger, DTOs |
| 1. Inyección por constructor con default | `this.repo = deps.repo ?? realRepo` | **Default para services**: testable sin mocks globales y reemplazable, sin ceremonia |
| 2. Contrato mínimo documentado | el service declara qué métodos usa de cada dependencia | Cuando conviene explicitar la dependencia (I) |
| 3. Puerto explícito | `class EmailSender { send() }` + adaptadores | Frontera con un proveedor externo, dos implementaciones reales, o un contrato que otros consumen |
| 4. Composition root | un único lugar que arma el grafo de objetos | Muchas implementaciones intercambiables por entorno o tenant; migración a hexagonal |

## Cómo decidir ante una abstracción nueva

1. **¿Qué problema concreto resuelve hoy?** "Por si mañana cambiamos X" no cuenta, salvo que X sea
   infraestructura y el costo de aislarla sea bajo.
2. **¿Cuántas implementaciones o variantes reales hay?** Con una sola, la abstracción suele ser
   indirección. Excepciones válidas: frontera con infraestructura, o un test que de otra forma
   necesitaría infraestructura real.
3. **¿Qué cuesta?** Archivos extra, saltos al leer, un contrato que mantener sincronizado.
4. **¿Hay una versión más barata?** Un parámetro con default en vez de un puerto, un objeto literal
   en vez de un registro dinámico, una función en vez de una clase.
5. **¿Se puede revertir fácil?** Si agregarla después es barato, se espera a necesitarla.

## Arquitectura por defecto

Capas por dominio, con un `shared/` técnico **sin conocimiento del negocio**:

```
routes / controllers   → HTTP: validar entrada, autenticar, llamar al service, dar forma a la respuesta
services               → reglas de negocio y orquestación (no conoce HTTP ni el ORM)
policies               → una regla aislada, en funciones puras (decide, no actúa)
repositories           → acceso a datos detrás de métodos con nombre de negocio (único lugar con el ORM)
infra (puertos)        → el contrato que usa el negocio + el adaptador del proveedor (único lugar con el SDK)
```

En un monorepo de microservicios, lo mismo dentro de cada servicio: la frontera entre servicios son
los eventos y las llamadas internas, no los imports.

**¿Dónde va un proveedor externo?** En el `infra/` del servicio **dueño de esa capacidad**. Se mueve a
`shared/` cuando lo necesita un segundo servicio: así nadie instala un SDK que no usa. Lo transversal
de verdad (el transporte del bus de eventos, el cache) sí va en `shared/`.

## Antipatrones frecuentes

| Antipatrón | Por qué duele | Alternativa |
| --- | --- | --- |
| Regla de negocio dentro del repositorio | No se puede testear sin base de datos y se rompe en silencio | Service o policy pura; el repositorio solo persiste |
| Repositorio base con CRUD genérico | Las tablas heredan operaciones que no admiten (rompe L) y el service termina hablando el idioma del ORM | Base con helpers protegidos; cada repositorio declara lo que su tabla admite |
| El service manipula instancias del ORM (`row.update(...)`) | El ORM se filtró a la lógica de negocio | Método con nombre de negocio en el repositorio, que devuelve datos |
| Puerto con una sola implementación "por si acaso" | Doble mantenimiento, sin beneficio | Inyección con default; el puerto cuando llegue el proveedor real |
| `jest.mock` global de módulos para testear un service | Tests frágiles y acoplados a rutas de import | Inyección por constructor |
| Enums de dominio exportados desde el archivo del model | Para leer un estado hay que cargar el ORM | Un `constants/domain-enums` como única puerta |
| Registro dinámico para 2 o 3 casos fijos | Indirección sin retorno | Objeto literal o `switch` exhaustivo |
| Fachada que también tiene lógica propia | Vuelve a crecer hasta ser el problema original | La fachada solo orquesta y delega |
| Capa "manager", "helper" o "handler" sin responsabilidad clara | Basurero de código | Ubicar en service, repositorio o `shared/` según qué es |

## Al revisar o tocar código existente

- **No se refactoriza por estética.** Un diseño imperfecto que funciona, se entiende y no está
  cambiando se deja como está. Se refactoriza cuando el código **está por cambiar** y su forma actual
  encarece ese cambio, o cuando hay un bug estructural.
- **Se mejora en la dirección del cambio**: si hay que tocar un service enorme para una funcionalidad,
  se extrae la parte que se toca, no todo el archivo.
- **Se respeta la convención del proyecto** aunque esta guía sugiera otra cosa.
- **Cambios de arquitectura y de comportamiento, separados.**

## Reglas que conviene verificar automáticamente

Las fronteras importantes se protegen con tests que analizan el código fuente:

- El ORM solo se usa en repositorios (y en la infraestructura de base de datos).
- El SDK de un proveedor externo solo se importa en su adaptador.
- `shared/` no importa nada de los módulos de negocio.
- Los services reciben sus dependencias por constructor y exportan también la clase.
- Entre módulos o servicios solo se usa la API pública (índice, eventos, cliente interno).

Cuando una guarda falla, casi siempre se corrige moviendo el código a su lugar. Relajar la guarda es
el último recurso y se discute aparte.

## Cuándo esta guía no aplica tal cual

- **Scripts, prototipos o herramientas internas pequeñas**: capas mínimas, o ninguna.
- **Dominios con reglas muy ricas** (muchas invariantes, mucho lenguaje del negocio): conviene un
  modelo de dominio explícito. Ahí Clean o hexagonal se pagan solos.
- **Varias implementaciones reales de una misma dependencia** (multi-proveedor, multi-tenant con
  backends distintos): ahí sí, puertos explícitos y composition root.
