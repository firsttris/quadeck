-- Heights of groups were saved but never used; now they count, so those from before start as automatic.
UPDATE `layouts` SET `h` = 0 WHERE `breakpoint` LIKE 'page|%' AND `widget_id` LIKE 'group:%';
