/**
 * The web tests run with the machine time zone on UTC, like CI. A business day must come from the
 * hospital time zone, never from the zone of the machine, and this makes a wrong use show up here.
 */
module.exports = async () => {
  process.env.TZ = 'UTC';
};
