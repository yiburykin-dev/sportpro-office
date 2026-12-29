<?
//<title>SPORTPRO OFFICE: цены и остатки</title>
/*
 Отправляет цены ОПТ–ОПТ3 (USD), остаток, вес и размеры товаров sportpro.kz в программу SPORTPRO OFFICE (Supabase).
 На сайте только читает: товары не меняет, файлов не создаёт. Программа сама сравнивает данные со своими и обновляет только изменившееся.
 По расписанию сначала спрашивает программу, пора ли отправлять (закончился обмен 1С, нажали «Обновить», прошли сутки). Если нет, ничего не читает и не отправляет.
 Кнопка «Экспортировать» в админке отправляет данные сразу.
 Место файла: /bitrix/php_interface/include/catalog_export/ (рядом с sportpro_office_setup.php).
 Секретный ключ хранится в профиле экспорта, в этом файле его нет.
*/
/** @global string $OFFICE_KEY */
/** @global string $OFFICE_TEST */
/** @global string $strExportErrorMessage */

$officeError = (static function ($key, $test, $byHand) {
	$url = 'https://urzfbbtmkombzsmbmusw.supabase.co/rest/v1/rpc/';
	$public = 'sb_publishable_B8lkp9aldgRNOl2ptdSPew_xrWCtx-n'; // открытый ключ программы, секретом не является
	$iblock = 250;                                   // «Основной каталог товаров» sportpro.kz
	$types = array(27 => 0, 24 => 1, 25 => 2, 26 => 3); // ОПТ, ОПТ1, ОПТ2, ОПТ3
	$props = array('a' => 3991, 'd' => 4287, 'w' => 4282); // артикул; габариты, см; вес нетто, кг

	if (defined('SPORTPRO_OFFICE_URL'))
		$url = SPORTPRO_OFFICE_URL;
	$key = trim((string)$key);
	if (!preg_match('/^[0-9a-f]{64}$/', $key))
		return 'не указан секретный ключ. Откройте профиль и вставьте ключ из Supabase';

	// Когда 1С последний раз обновляла сайт: по этой дате менеджер видит, насколько свежие остатки.
	$siteAt = 0;
	foreach ((array)glob($_SERVER['DOCUMENT_ROOT'].'/upload/1c_catalog/{*,.htaccess}', GLOB_BRACE) as $file)
		$siteAt = max($siteAt, (int)@filemtime($file));
	$siteAt = $siteAt ? gmdate('Y-m-d\TH:i:s\Z', $siteAt) : null;

	$send = static function ($name, $body, $wait) use ($url, $public) {
		$http = new \Bitrix\Main\Web\HttpClient(array('socketTimeout' => min($wait, 15), 'streamTimeout' => $wait, 'redirect' => false));
		$http->setHeader('Content-Type', 'application/json');
		$http->setHeader('apikey', $public);
		$text = (string)$http->post($url.$name, $body);
		return array((int)$http->getStatus(), json_decode($text, true), $http->getError());
	};

	if (!$byHand)
	{
		list($status, $answer) = $send('sportpro_prices_ask', json_encode(array('key' => $key, 'site' => $siteAt)), 6);
		// 404: в базе ещё нет prices-now.sql, работаем по-старому. Нет связи или не подошёл ключ: молчим, чтобы не засорять журнал
		// каждые 5 минут. В программе видно, что сайт не выходит на связь, а причину покажет «Экспортировать» в админке.
		if ($status !== 404 && ($status !== 200 || !is_array($answer) || empty($answer['go'])))
			return '';
	}

	if (!\Bitrix\Main\Loader::includeModule('iblock') || !\Bitrix\Main\Loader::includeModule('catalog'))
		return 'не подключились модули каталога';

	$db = \Bitrix\Main\Application::getConnection();
	$in = implode(',', array_keys($types));
	$rows = array();

	$res = $db->query("SELECT E.ID, E.NAME, E.PREVIEW_TEXT, P.QUANTITY FROM b_iblock_element E LEFT JOIN b_catalog_product P ON P.ID = E.ID"
		." WHERE E.IBLOCK_ID = ".$iblock." AND E.WF_PARENT_ELEMENT_ID IS NULL"
		." AND EXISTS (SELECT 1 FROM b_catalog_price C WHERE C.PRODUCT_ID = E.ID AND C.CATALOG_GROUP_ID IN (".$in.")) ORDER BY E.ID");
	while ($r = $res->fetch())
		$rows[(int)$r['ID']] = array('a' => '', 'n' => (string)$r['NAME'], 'p' => (string)$r['PREVIEW_TEXT'], 'c' => array(null, null, null, null), 'q' => (string)$r['QUANTITY'], 'd' => '', 'w' => '');
	if (!$rows)
		return 'в каталоге не нашлось товаров с ценами ОПТ';

	$res = $db->query("SELECT C.PRODUCT_ID, C.CATALOG_GROUP_ID, C.PRICE, C.CURRENCY FROM b_catalog_price C INNER JOIN b_iblock_element E ON E.ID = C.PRODUCT_ID"
		." WHERE E.IBLOCK_ID = ".$iblock." AND C.CATALOG_GROUP_ID IN (".$in.") AND (C.QUANTITY_FROM IS NULL OR C.QUANTITY_FROM <= 1) ORDER BY C.ID");
	while ($r = $res->fetch())
	{
		$id = (int)$r['PRODUCT_ID'];
		if (isset($rows[$id]) && $r['CURRENCY'] === 'USD')
			$rows[$id]['c'][$types[(int)$r['CATALOG_GROUP_ID']]] = (string)$r['PRICE'];
	}

	foreach (array_chunk(array_keys($rows), 500) as $ids)
	{
		$res = \CIBlockElement::GetPropertyValues($iblock, array('ID' => $ids), false, array('ID' => array_values($props)));
		while ($r = $res->Fetch())
		{
			$id = (int)$r['IBLOCK_ELEMENT_ID'];
			if (!isset($rows[$id]))
				continue;
			foreach ($props as $field => $prop)
			{
				$v = isset($r[$prop]) ? $r[$prop] : '';
				if (is_array($v))
					$v = (string)reset($v);
				$rows[$id][$field] = (string)$v;
			}
		}
	}

	$rows = array_values($rows);
	if (!\Bitrix\Main\Application::isUtfMode())
		$rows = \Bitrix\Main\Text\Encoding::convertEncoding($rows, SITE_CHARSET, 'UTF-8');
	$body = json_encode(array('key' => $key, 'payload' => array('rows' => $rows, 'site_at' => $siteAt, 'test' => $test === 'Y')), JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
	if ($body === false)
		return 'не удалось подготовить данные: '.json_last_error_msg();

	list($status, $answer, $errors) = $send('sportpro_prices_push', $body, 60);
	if ($status !== 200)
	{
		if (!$status)
			return 'нет связи с программой: '.implode('; ', $errors);
		return (is_array($answer) && !empty($answer['message']) ? $answer['message'] : 'ответ '.$status);
	}
	if (is_array($answer) && isset($answer['status']) && $answer['status'] === 'rejected')
		return 'программа не приняла данные, прежние цены сохранены: '.$answer['note'];
	return '';
})(
	isset($OFFICE_KEY) ? $OFFICE_KEY : '',
	isset($OFFICE_TEST) ? $OFFICE_TEST : 'N',
	isset($_REQUEST['ACTION'], $_REQUEST['ACT_FILE']) && $_REQUEST['ACTION'] === 'EXPORT' && $_REQUEST['ACT_FILE'] === 'sportpro_office'
);

if ($officeError !== '')
{
	$strExportErrorMessage = (isset($strExportErrorMessage) ? $strExportErrorMessage : '').'SPORTPRO OFFICE: '.htmlspecialcharsbx($officeError)."\n";
	CEventLog::Add(array('SEVERITY' => 'WARNING', 'AUDIT_TYPE_ID' => 'SPORTPRO_OFFICE', 'MODULE_ID' => 'catalog', 'ITEM_ID' => 'prices', 'DESCRIPTION' => $officeError));
}
unset($officeError);
