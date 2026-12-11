# Criterio de trabajo en este backend

Este archivo es portable: no habla de ningún proyecto en particular. Lo específico del repositorio
(comandos, estructura real, reglas propias) va en el `CLAUDE.md` de la raíz.

## Filosofía

- **KISS + YAGNI + SOLID pragmático.** Código simple y responsabilidades claras. Nada "por si acaso".
- **SOLID se usa para detectar problemas de diseño, no como meta.** S, L e I casi siempre; O cuando
  las variantes crecen de verdad; D de forma **selectiva**: se invierte la infraestructura
  (persistencia, proveedores externos, transacciones, reloj) y no lo puro ni lo estable.
- **La lógica de negocio no importa infraestructura: la recibe.** Un service no sabe qué base, qué
  proveedor de correo ni qué librería de hash hay debajo. Cada capacidad externa tiene un puerto y su
  adaptador; cambiar de proveedor es escribir otro adaptador.
- **Las abstracciones se justifican.** Un puerto o un registro se introducen cuando aportan algo
  concreto (frontera con infraestructura, segunda implementación real, variantes que crecen), no por
  costumbre. Si aportan, se introducen sin culpa: YAGNI no prohíbe abstraer, prohíbe abstraer sin motivo.
- **La inversión más barata primero**: inyección por constructor con la implementación real como
  default (`deps.x ?? realX`) da testabilidad y punto de reemplazo sin contenedores ni interfaces.
  Los puertos explícitos llegan cuando hay una frontera con un proveedor o una segunda implementación.

## Qué se invierte y qué no

| Sí se invierte | No se abstrae |
| --- | --- |
| Base de datos y ORM (solo en repositorios) | Funciones puras y cálculos |
| Proveedores externos: correo, SMS, storage, pagos, push | Utilidades de formato, errores, logger, DTOs |
| Hash de contraseñas, colas, cache | Primitivas criptográficas detrás de una utilidad compartida |
| Transacciones, reloj y aleatoriedad cuando el test los necesita controlar | Constantes y catálogos |

## Cómo trabajar

- **Respetar las convenciones del proyecto** antes que la versión "ideal". Si una convención parece
  mal, se propone cambiarla aparte; no se cambia en un solo archivo.
- **No refactorizar por estética.** Se mejora el código que está por cambiar, en la dirección del
  cambio. Lo que funciona, se entiende y nadie toca, se deja.
- **Refactor y cambio de comportamiento, separados** (commits o PRs distintos).
- **Las fronteras se verifican con tests** que analizan el código fuente, no con buena voluntad. Si
  una guarda de arquitectura falla, se mueve el código a su lugar; relajar la guarda se discute aparte.
- **Una regla de negocio nunca vive en la infraestructura.** Una política escondida en un repositorio
  no se puede testear, y lo que no se testea se rompe en silencio.
- **La documentación debe coincidir con el código.** Si se cambia algo que un documento describe, se
  actualiza el documento en el mismo cambio.
- **Explicar los trade-offs** al proponer un diseño: qué se gana, qué cuesta y qué alternativa más
  simple se descartó.

Para el criterio completo (ejemplos buenos y malos, costos de cada decisión, checklist) usa el skill
**`layered-backend`** al diseñar una funcionalidad, al revisar código o al dudar si conviene una
abstracción.
