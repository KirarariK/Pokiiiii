// Copier un texte et télécharger un fichier, sans dépendance ni script en ligne.

/** Copie un texte dans le presse-papiers. @returns {Promise<boolean>} vrai si la copie a réussi */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Contexte non sécurisé ou permission refusée : on passe par une zone de texte sélectionnée.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Télécharge un contenu texte sous un nom de fichier (lien temporaire vers un Blob : aucun serveur). */
export function downloadText(filename, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Le navigateur a besoin d'un instant pour lancer l'enregistrement avant que l'adresse ne soit libérée.
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
