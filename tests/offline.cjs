// При установке расширение скачивает общий список. В тестах рабочий сервер
// недоступен, иначе настоящий список затирал бы тестовые правила. Прокси
// отключён, потому что он сам разрешает имена и обходит запрет.
const blockRulesServer = ['--no-proxy-server', '--host-resolver-rules=MAP blockads.2x2.ceo ~NOTFOUND'];

module.exports = { blockRulesServer };
