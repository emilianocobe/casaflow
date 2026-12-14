# Avisos por mail de CasaFlow

Un script de Google que lee la agenda de la app nueva y manda los mails desde el Gmail de quien creó la casa.

- **Todos los días a las 19 h:** a cada persona que mañana tiene un bloque, un recordatorio. Los domingos no, porque ya le llegó la semana.
- **Los domingos a las 18 h:** a cada persona, su semana y el plan de todo el equipo.
- **A la administración:** el domingo, el plan de la semana; los demás días, un resumen solo si hubo cambios o hay bloques sin cubrir.

Para que alguien no los reciba: en la app, Equipo → Editar → destildar "Recibe avisos por mail".

## Instalación (una sola vez, con la cuenta que creó la casa)

1. Entrá a https://script.google.com y tocá **Nuevo proyecto**. Ponele de nombre "Avisos CasaFlow".
2. Borrá lo que hay en el editor y pegá todo el contenido de `Codigo.gs`
   (https://raw.githubusercontent.com/emilianocobe/casaflow/main/avisos/Codigo.gs). Guardá con Ctrl+S.
3. A la izquierda, el engranaje **Configuración del proyecto** → tildá **Mostrar el archivo de manifiesto "appsscript.json" en el editor**.
4. Volvé al editor (el ícono `< >`), abrí **appsscript.json**, borrá todo y pegá el contenido de `appsscript.json`
   (https://raw.githubusercontent.com/emilianocobe/casaflow/main/avisos/appsscript.json). Guardá con Ctrl+S.
5. Arriba, en el selector de funciones, elegí **instalar** y tocá **Ejecutar**.
6. Google pide permiso: **Revisar permisos** → elegí tu cuenta → "Google no verificó esta app" → **Configuración avanzada** →
   **Ir a Avisos CasaFlow (no seguro)** → **Permitir**. Es tu propio script: el aviso aparece porque no está publicado.
7. Te llegan 3 mails de **[Prueba]** a vos solo. En la app, Equipo → "Avisos por mail" pasa a decir "Activados".

Para dejar de mandar avisos: elegí **desinstalar** y tocá Ejecutar.
