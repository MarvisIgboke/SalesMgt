<?php

return [
    /*
     * Notify Business Admins when a single power source has been running
     * longer than this many minutes without an OFF event.
     */
    'long_run_minutes' => (int) env('POWER_LONG_RUN_MINUTES', 720),

    /*
     * Notify Business Admins when no source was ON for this many minutes
     * within a day (a "No power" gap).
     */
    'gap_alert_minutes' => (int) env('POWER_GAP_MINUTES', 30),
];
