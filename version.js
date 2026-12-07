/* PRIME MOTO CRM — версия приложения */
const APP_VERSION = '1.4.3';

document.addEventListener('DOMContentLoaded', () => {
  // В предыдущей HTML-версии подсказки для ИИ ошибочно называли Gemini «Anthropic».
  const aiDescription = document.querySelector('#aiSetupBox .ai-setup > p');
  if (aiDescription) aiDescription.textContent = 'Ключ Google Gemini хранится только на этом устройстве. В ИИ отправляется сводка по товарам, продажам и расходам.';
  const aiKey = document.getElementById('aiKey');
  if (aiKey) aiKey.placeholder = 'AIza...';
  const aiModel = document.getElementById('aiModel');
  if (aiModel) aiModel.placeholder = 'gemini-2.5-flash';
  const aiUrl = document.getElementById('aiUrl');
  if (aiUrl) aiUrl.placeholder = 'https://generativelanguage.googleapis.com/v1beta/models';
});
