<?
//<title>SPORTPRO OFFICE: цены и остатки</title>
/** @global CMain $APPLICATION */
/** @global string $ACTION */
/** @global array $arOldSetupVars */
/** @global string $SETUP_PROFILE_NAME */

IncludeModuleLangFile($_SERVER['DOCUMENT_ROOT'].'/bitrix/modules/catalog/export_setup_templ.php');
global $APPLICATION, $USER;

$arSetupErrors = array();
if (($ACTION == 'EXPORT_EDIT' || $ACTION == 'EXPORT_COPY') && $STEP == 1)
{
	foreach (array('OFFICE_KEY', 'OFFICE_TEST', 'SETUP_PROFILE_NAME') as $field)
		if (isset($arOldSetupVars[$field]))
			${$field} = $arOldSetupVars[$field];
	unset($field);
}

if ($STEP > 1)
{
	$OFFICE_KEY = $_REQUEST['OFFICE_KEY'] = $_POST['OFFICE_KEY'] = trim((string)(isset($_POST['OFFICE_KEY']) ? $_POST['OFFICE_KEY'] : ''));
	$OFFICE_TEST = $_REQUEST['OFFICE_TEST'] = $_POST['OFFICE_TEST'] = (isset($_POST['OFFICE_TEST']) && $_POST['OFFICE_TEST'] === 'Y' ? 'Y' : 'N');
	if (!preg_match('/^[0-9a-f]{64}$/', $OFFICE_KEY))
		$arSetupErrors[] = 'Ключ состоит из 64 символов: цифры и буквы от a до f. Скопируйте его из Supabase целиком.';
	if (($ACTION == 'EXPORT_SETUP' || $ACTION == 'EXPORT_EDIT' || $ACTION == 'EXPORT_COPY') && (!isset($SETUP_PROFILE_NAME) || trim($SETUP_PROFILE_NAME) == ''))
		$arSetupErrors[] = 'Укажите название профиля.';
	if (!empty($arSetupErrors))
		$STEP = 1;
}

$context = new CAdminContextMenu(array(array(
	'TEXT' => GetMessage('CATI_ADM_RETURN_TO_LIST'),
	'TITLE' => GetMessage('CATI_ADM_RETURN_TO_LIST_TITLE'),
	'LINK' => '/bitrix/admin/cat_export_setup.php?lang='.LANGUAGE_ID,
	'ICON' => 'btn_list',
)));
$context->Show();
if (!empty($arSetupErrors))
	ShowError(implode('<br>', $arSetupErrors));

$actionParams = (isset($adminSidePanelHelper) && is_object($adminSidePanelHelper) && $adminSidePanelHelper->isSidePanel() ? '?IFRAME=Y&IFRAME_TYPE=SIDE_SLIDER' : '');
?>
<form method="post" action="<?=$APPLICATION->GetCurPage().$actionParams ?>" name="sportpro_office_form">
<?
$tabControl = new CAdminTabControl('tabOffice', array(array('DIV' => 'office_edit1', 'TAB' => 'SPORTPRO OFFICE', 'ICON' => 'store', 'TITLE' => 'Отправка цен и остатков в программу')), false, true);
$tabControl->Begin();
$tabControl->BeginNextTab();
if ($STEP == 1)
{
?>
<tr>
	<td width="40%">Секретный ключ из Supabase:</td>
	<td width="60%"><input type="password" name="OFFICE_KEY" value="<?=htmlspecialcharsbx(isset($OFFICE_KEY) ? $OFFICE_KEY : '') ?>" size="50" autocomplete="new-password"></td>
</tr>
<tr>
	<td width="40%">Проба: сравнить, но ничего не менять:</td>
	<td width="60%"><input type="hidden" name="OFFICE_TEST" value="N"><input type="checkbox" name="OFFICE_TEST" value="Y"<?=(!isset($OFFICE_TEST) || $OFFICE_TEST == 'Y' ? ' checked' : '') ?>></td>
</tr>
<tr>
	<td width="40%">&nbsp;</td>
	<td width="60%"><small>Результат виден в программе: Office → КП → «База цен». Когда проба устроит, снимите галочку.</small></td>
</tr>
<?
	if ($ACTION == 'EXPORT_SETUP' || $ACTION == 'EXPORT_EDIT' || $ACTION == 'EXPORT_COPY')
	{
?>
<tr>
	<td width="40%">Название профиля:</td>
	<td width="60%"><input type="text" name="SETUP_PROFILE_NAME" value="<?=htmlspecialcharsbx(isset($SETUP_PROFILE_NAME) && $SETUP_PROFILE_NAME != '' ? $SETUP_PROFILE_NAME : 'SPORTPRO OFFICE') ?>" size="50"></td>
</tr>
<?
	}
}
else
	$FINITE = true;
$tabControl->EndTab();
$tabControl->Buttons();
echo bitrix_sessid_post();
if ($ACTION == 'EXPORT_EDIT' || $ACTION == 'EXPORT_COPY')
{
	?><input type="hidden" name="PROFILE_ID" value="<?=intval($PROFILE_ID) ?>"><?
}
if ($STEP < 2)
{
	?><input type="hidden" name="lang" value="<?=LANGUAGE_ID ?>">
	<input type="hidden" name="ACT_FILE" value="<?=htmlspecialcharsbx($_REQUEST['ACT_FILE']) ?>">
	<input type="hidden" name="ACTION" value="<?=htmlspecialcharsbx($ACTION) ?>">
	<input type="hidden" name="STEP" value="<?=intval($STEP) + 1 ?>">
	<input type="hidden" name="SETUP_FIELDS_LIST" value="OFFICE_KEY,OFFICE_TEST">
	<input type="submit" value="<?=($ACTION == 'EXPORT' ? 'Отправить' : 'Сохранить') ?>"><?
}
$tabControl->End();
?></form>
