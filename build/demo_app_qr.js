  if(window.APP_DEMO){
    if(!(await pregunta('MODO PRUEBA: aquí se abre la cámara para escanear el QR del taller. ¿Simular que ya lo escaneaste?', 'Simular QR'))) return;
    promesaUbicacion = Promise.resolve(null); enviarChecada('demo'); return;
  }
