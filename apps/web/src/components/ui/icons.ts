/**
 * The one icon for each meaning, app-wide. Pages import an icon from here by
 * what it means (`TrashIcon`, `ShareIcon`), never an `@icon/...svg` path, so a
 * meaning always draws the same glyph and a glyph always means one thing.
 * To change how a meaning looks, change its line here. ast-grep
 * `tsx-icon-from-registry` fails a page that imports a registered glyph, or
 * a glyph this file retired, by path.
 *
 * Shell meanings use the Quewd family (`sidebar-next/quewd-icons`); kinds of
 * item match `ENTITY_ICON_CONFIGS` (`@core/component/EntityIcon`).
 */
import {
  IQOutlineIcon,
  QuewdFilterIcon,
  QuewdHomeOutlineIcon,
  QuewdMessagesOutlineIcon,
  QuewdNotificationsOutlineIcon,
  QuewdSearchIcon,
} from '@components/app/sidebar-next/quewd-icons';
import ShareSvg from '@icon/share.svg';
import FolderFillSvg from '@icon/system/fill/folder-simple-fill.svg';
import StarFillSvg from '@icon/system/fill/star-fill.svg';
import ArchiveSvg from '@icon/system/regular/archive.svg';
import OpenExternalSvg from '@icon/system/regular/arrow-square-out.svg';
import YapSvg from '@icon/system/regular/audio-lines.svg';
import CalendarSvg from '@icon/system/regular/calendar-blank.svg';
import CheckSvg from '@icon/system/regular/check.svg';
import CopySvg from '@icon/system/regular/copy.svg';
import ProjectSvg from '@icon/system/regular/cube.svg';
import MoreSvg from '@icon/system/regular/dots-three.svg';
import DownloadSvg from '@icon/system/regular/download-simple.svg';
import EmailSvg from '@icon/system/regular/envelope.svg';
import FileSvg from '@icon/system/regular/file.svg';
import ArchiveFileSvg from '@icon/system/regular/file-archive.svg';
import CsvFileSvg from '@icon/system/regular/file-csv.svg';
import UnknownFileSvg from '@icon/system/regular/file-dashed.svg';
import DocFileSvg from '@icon/system/regular/file-doc.svg';
import HtmlFileSvg from '@icon/system/regular/file-html.svg';
import PdfFileSvg from '@icon/system/regular/file-pdf.svg';
import SlidesFileSvg from '@icon/system/regular/file-ppt.svg';
import VideoFileSvg from '@icon/system/regular/file-video.svg';
import FilesSvg from '@icon/system/regular/files.svg';
import FolderSvg from '@icon/system/regular/folder-simple.svg';
import NewFolderSvg from '@icon/system/regular/folder-simple-plus.svg';
import SharedFolderSvg from '@icon/system/regular/folder-simple-user.svg';
import SettingsSvg from '@icon/system/regular/gear.svg';
import ChannelSvg from '@icon/system/regular/hash-straight.svg';
import ImageSvg from '@icon/system/regular/image.svg';
import InfoSvg from '@icon/system/regular/info.svg';
import LinkSvg from '@icon/system/regular/link.svg';
import TaskSvg from '@icon/system/regular/list-checks.svg';
import PrivateSvg from '@icon/system/regular/lock-simple.svg';
import EditSvg from '@icon/system/regular/pencil-simple.svg';
import CallSvg from '@icon/system/regular/phone-call.svg';
import NewSvg from '@icon/system/regular/plus.svg';
import PinSvg from '@icon/system/regular/push-pin.svg';
import SortSvg from '@icon/system/regular/sort-ascending.svg';
import SortDescendingSvg from '@icon/system/regular/sort-descending.svg';
import AgentSvg from '@icon/system/regular/sparkle.svg';
import LoadingSvg from '@icon/system/regular/spinner.svg';
import StarSvg from '@icon/system/regular/star.svg';
import TrashSvg from '@icon/system/regular/trash.svg';
import UploadSvg from '@icon/system/regular/upload-simple.svg';
import InviteSvg from '@icon/system/regular/user-plus.svg';
import CloseSvg from '@icon/system/regular/x.svg';

/* Places and people */
export const HomeIcon = QuewdHomeOutlineIcon;
export const SearchIcon = QuewdSearchIcon;
export const NotificationsIcon = QuewdNotificationsOutlineIcon;
/** Messages: a conversation with people. */
export const ChatIcon = QuewdMessagesOutlineIcon;
/** iQ, the assistant, and its chats. */
export const IQIcon = IQOutlineIcon;
/** An AI agent or teammate, and AI actions. */
export const AgentIcon = AgentSvg;
export const ChannelIcon = ChannelSvg;
export const InviteIcon = InviteSvg;
export const PrivateIcon = PrivateSvg;
export const CallIcon = CallSvg;
export const EmailIcon = EmailSvg;
export const CalendarIcon = CalendarSvg;

/* Things in Assets and Quew */
export const FolderIcon = FolderSvg;
/** A chosen or open folder. */
export const FolderFilledIcon = FolderFillSvg;
export const NewFolderIcon = NewFolderSvg;
export const SharedFolderIcon = SharedFolderSvg;
export const FileIcon = FileSvg;
export const FilesIcon = FilesSvg;
export const DocFileIcon = DocFileSvg;
export const PdfFileIcon = PdfFileSvg;
export const CsvFileIcon = CsvFileSvg;
export const ArchiveFileIcon = ArchiveFileSvg;
export const VideoFileIcon = VideoFileSvg;
export const ImageIcon = ImageSvg;
export const HtmlFileIcon = HtmlFileSvg;
export const SlidesFileIcon = SlidesFileSvg;
export const UnknownFileIcon = UnknownFileSvg;
export const TaskIcon = TaskSvg;
export const ProjectIcon = ProjectSvg;

/* Actions */
export const NewIcon = NewSvg;
export const EditIcon = EditSvg;
export const CopyIcon = CopySvg;
export const LinkIcon = LinkSvg;
export const ShareIcon = ShareSvg;
export const DownloadIcon = DownloadSvg;
export const UploadIcon = UploadSvg;
export const StarIcon = StarSvg;
/** A starred item. */
export const StarFilledIcon = StarFillSvg;
export const PinIcon = PinSvg;
export const ArchiveIcon = ArchiveSvg;
export const TrashIcon = TrashSvg;
export const FilterIcon = QuewdFilterIcon;
export const SortIcon = SortSvg;
/** The sort when it runs high to low. */
export const SortDescendingIcon = SortDescendingSvg;
export const SettingsIcon = SettingsSvg;
export const MoreIcon = MoreSvg;
export const OpenExternalIcon = OpenExternalSvg;
export const InfoIcon = InfoSvg;
export const CloseIcon = CloseSvg;
export const CheckIcon = CheckSvg;
export const LoadingIcon = LoadingSvg;
/** Yap: talk, and the shortest version of what you said lands in the box. */
export const YapIcon = YapSvg;
